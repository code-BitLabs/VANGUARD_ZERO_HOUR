import * as THREE from 'three';
import { smoothstep01 } from '@/src/core/math/scalar';
import type { InputQueryPort } from '@/src/gameplay/contracts/GameplayPorts';
import {
  DEFAULT_GAMEPLAY_PREFERENCES,
  type GameplayPreferences,
} from '@/src/gameplay/contracts/GameplayPorts';
import {
  VAULT_CAPSULE_HEIGHT,
  VaultMode,
  VaultProbeResult,
} from '@/src/physics/solvers/CollisionSystem';
import { PHYSICS_MASKS } from '@/src/physics/contracts/PhysicsLayers';
import type { CharacterMoveResult } from '@/src/physics/contracts/PhysicsTypes';
import { AGENT_TRAVERSAL_PROFILES } from '@/src/navigation/AgentTraversalProfile';
import { CollisionWorld, LadderVolume } from '@/src/physics/CollisionWorld';
import type { PlayerMovementTelemetry } from '@/src/core/contracts/telemetry';

export class PlayerMotor {
  public readonly position = new THREE.Vector3(0, 0, 58);
  public readonly prevPosition = new THREE.Vector3(0, 0, 58);
  public readonly velocity = new THREE.Vector3();
  public grounded = true;
  public currentSpeed = 0;
  public airTimeSec = 0;
  public lastJumpImpulse = 0;
  public lastLandImpulse = 0;

  public isSprinting = false;
  public isCrouching = false;
  public isSliding = false;
  public isVaulting = false;
  public canVault = false;
  public isClimbingLadder = false;
  public canClimbLadder = false;
  public activeLadder: LadderVolume | null = null;

  public slideTimer = 0;
  public slideDir = new THREE.Vector3();
  public crouchBlend = 0;
  public stepDistAccum = 0;

  public vaultPitchOffset = 0;
  public vaultRollOffset = 0;
  public vaultMode: VaultMode = 'vault_over';
  public vaultObstacleId: string | null = null;
  public vaultElapsed = 0;
  public vaultDuration = 0.36;
  public vaultStartX = 0;
  public vaultStartY = 0;
  public vaultStartZ = 0;
  public vaultHoldX = 0;
  public vaultHoldZ = 0;
  public vaultClearX = 0;
  public vaultClearZ = 0;
  public vaultApexY = 0;
  public vaultLandX = 0;
  public vaultLandY = 0;
  public vaultLandZ = 0;
  public vaultDirX = 0;
  public vaultDirZ = -1;
  public vaultLandCrouched = false;

  public accelState: PlayerMovementTelemetry['accelState'] = 'IDLE';
  public lastMoveResult: CharacterMoveResult | null = null;
  public vaultProbeCooldownSec = 0;
  public ladderCooldownSec = 0;
  public ladderStepAccum = 0;

  public preferences: GameplayPreferences = DEFAULT_GAMEPLAY_PREFERENCES;
  /**
   * Toggle-mode sprint latch (only read when `holdToSprint` is false).
   * `sprintPressSeenLastStep` collapses one physical press to one flip: `wasActionPressed` stays
   * true across every fixed substep of a rendered frame, so a tap on a 30 fps frame (2 substeps)
   * would otherwise toggle twice.
   */
  private sprintToggleLatched = false;
  private sprintPressSeenLastStep = false;
  /** Held crouch was released; stand up as soon as the slide (if any) releases the stance. */
  private crouchReleasePending = false;
  private crouchHeldLastStep = false;
  private crouchPressSeenLastStep = false;
  private previousHoldToSprint: boolean = DEFAULT_GAMEPLAY_PREFERENCES.holdToSprint;
  private previousHoldToCrouch: boolean = DEFAULT_GAMEPLAY_PREFERENCES.holdToCrouch;

  public readonly standingHeight = AGENT_TRAVERSAL_PROFILES.player.standingHeight;
  public readonly crouchedHeight = AGENT_TRAVERSAL_PROFILES.player.crouchedHeight;
  public readonly capsuleRadius = AGENT_TRAVERSAL_PROFILES.player.capsuleRadius;
  public readonly stepHeight = AGENT_TRAVERSAL_PROFILES.player.maxStepHeight;

  private readonly _fwd = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _wish = new THREE.Vector3();

  public readonly _moveResultScratch: CharacterMoveResult = {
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

  public readonly _vaultProbeScratch: VaultProbeResult = {
    canVault: false,
    mode: 'vault_over',
    obstacleId: null,
    obstacleTopY: 0,
    entryX: 0,
    entryZ: 0,
    entryDistance: 0,
    exitX: 0,
    exitZ: 0,
    landX: 0,
    landY: 0,
    landZ: 0,
    landCrouched: false,
    thickness: 0,
    obstacleHeight: 0,
  };

  spawn(x: number, y: number, z: number, collision?: CollisionWorld): void {
    const rawFeetY = y - 1.65;
    const groundedY = collision
      ? collision.getSupportHeightAt(
          x,
          Math.max(rawFeetY, collision.getTerrainHeightOnly(x, z)),
          z,
          this.standingHeight,
          this.stepHeight,
          AGENT_TRAVERSAL_PROFILES.player.maxSlopeDeg
        )
      : Math.max(0, rawFeetY);
    this.position.set(x, groundedY, z);
    this.prevPosition.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.grounded = true;
    this.isSprinting = false;
    this.isCrouching = false;
    this.isSliding = false;
    this.isVaulting = false;
    this.canVault = false;
    this.isClimbingLadder = false;
    this.canClimbLadder = false;
    this.activeLadder = null;
    this.slideTimer = 0;
    this.crouchBlend = 0;
    this.airTimeSec = 0;
    this.currentSpeed = 0;
    this.vaultPitchOffset = 0;
    this.vaultRollOffset = 0;
    this.accelState = 'IDLE';
    this.lastMoveResult = null;
    this.clearInputLatches();
  }

  snapInterpolation(): void {
    this.prevPosition.copy(this.position);
  }

  reset(): void {
    this.position.set(0, 0, 58);
    this.prevPosition.set(0, 0, 58);
    this.velocity.set(0, 0, 0);
    this.grounded = true;
    this.isSprinting = false;
    this.isCrouching = false;
    this.isSliding = false;
    this.isVaulting = false;
    this.canVault = false;
    this.isClimbingLadder = false;
    this.canClimbLadder = false;
    this.activeLadder = null;
    this.slideTimer = 0;
    this.crouchBlend = 0;
    this.currentSpeed = 0;
    this.airTimeSec = 0;
    this.vaultPitchOffset = 0;
    this.vaultRollOffset = 0;
    this.accelState = 'IDLE';
    this.lastMoveResult = null;
    this.clearInputLatches();
  }

  setPreferences(preferences: GameplayPreferences): void {
    // The engine reuses one scratch object, so the previous modes are kept as their own fields:
    // comparing against `this.preferences` would compare the scratch object with itself.
    if (this.previousHoldToSprint !== preferences.holdToSprint) {
      this.sprintToggleLatched = false;
    }
    if (this.previousHoldToCrouch !== preferences.holdToCrouch) {
      this.clearCrouchLatches();
    }
    this.previousHoldToSprint = preferences.holdToSprint;
    this.previousHoldToCrouch = preferences.holdToCrouch;
    this.preferences = preferences;
  }

  /**
   * Drops hold/toggle intent. Called on respawn, reset and death so a latch captured before the
   * state change can never drive movement the player never asked for in the new state.
   */
  clearInputLatches(): void {
    this.sprintToggleLatched = false;
    this.clearCrouchLatches();
  }

  private clearCrouchLatches(): void {
    this.crouchReleasePending = false;
    this.crouchHeldLastStep = false;
  }

  getActiveCapsuleDimensions(): { radius: number; height: number } {
    const height = this.isSliding
      ? 0.95
      : this.isCrouching
        ? this.crouchedHeight
        : this.standingHeight;
    return {
      radius: this.capsuleRadius,
      height,
    };
  }

  cancelVault(collision: CollisionWorld | null): void {
    if (!this.isVaulting) {
      this.canVault = false;
      return;
    }
    this.isVaulting = false;
    this.canVault = false;
    this.vaultObstacleId = null;
    this.velocity.x = THREE.MathUtils.clamp(this.velocity.x, -3.5, 3.5);
    this.velocity.z = THREE.MathUtils.clamp(this.velocity.z, -3.5, 3.5);
    this.velocity.y = Math.min(0, this.velocity.y);
    if (collision && !collision.canStandUp(this.position, this.capsuleRadius, this.standingHeight, 'player')) {
      this.isCrouching = true;
    } else {
      this.isCrouching = false;
    }
  }

  tryMountLadder(collision: CollisionWorld, yaw: number, onAttachFootstep?: () => void): boolean {
    if (this.isClimbingLadder || this.isVaulting || this.ladderCooldownSec > 0) {
      return false;
    }
    const lookX = -Math.sin(yaw);
    const lookZ = -Math.cos(yaw);
    const candidate = collision.findMountableLadder(
      this.position.x,
      this.position.y,
      this.position.z,
      lookX,
      lookZ,
      1.3
    );
    if (!candidate) return false;
    this.attachToLadder(candidate.ladder, candidate.entrySide, onAttachFootstep);
    return true;
  }

  attachToLadder(ladder: LadderVolume, entrySide: 'bottom' | 'top', onAttachFootstep?: () => void): void {
    this.activeLadder = ladder;
    this.isClimbingLadder = true;
    this.canClimbLadder = false;
    this.isSprinting = false;
    this.isSliding = false;
    this.isCrouching = false;
    this.grounded = false;
    this.airTimeSec = 0;
    this.velocity.set(0, 0, 0);
    this.ladderStepAccum = 0;

    const climbOffset = this.capsuleRadius + 0.1;
    this.position.x = ladder.x + ladder.normalX * climbOffset;
    this.position.z = ladder.z + ladder.normalZ * climbOffset;
    if (entrySide === 'top') {
      this.position.y = Math.max(ladder.bottomY, ladder.topY - 0.65);
    } else {
      this.position.y = THREE.MathUtils.clamp(this.position.y, ladder.bottomY, ladder.topY - 0.35);
    }
    onAttachFootstep?.();
  }

  dismountLadder(jumpOff: boolean): void {
    if (!this.isClimbingLadder) return;
    const lad = this.activeLadder;
    this.isClimbingLadder = false;
    this.activeLadder = null;
    this.ladderCooldownSec = 0.38;
    if (jumpOff && lad) {
      this.velocity.set(lad.normalX * 3.8, 4.8, lad.normalZ * 3.8);
      this.grounded = false;
    }
  }

  stepLadderClimb(
    dt: number,
    input: InputQueryPort,
    collision: CollisionWorld,
    forwardAxis: number,
    pitch: number,
    onFootstep?: (volume: number) => void
  ): void {
    const lad = this.activeLadder;
    if (!lad) {
      this.isClimbingLadder = false;
      return;
    }

    if (input.wasActionPressed('jump')) {
      this.dismountLadder(true);
      return;
    }
    if (input.wasActionPressed('crouch')) {
      this.dismountLadder(false);
      this.velocity.set(lad.normalX * 0.8, 0, lad.normalZ * 0.8);
      return;
    }

    const lookDirSign = pitch < -0.58 ? -1 : 1;
    const climbInput = Math.abs(forwardAxis) > 0.08 ? forwardAxis * lookDirSign : 0;
    const climbSpeed = 3.85;
    const vy = climbInput * climbSpeed;

    const climbOffset = this.capsuleRadius + 0.1;
    const targetX = lad.x + lad.normalX * climbOffset;
    const targetZ = lad.z + lad.normalZ * climbOffset;
    this.position.x = THREE.MathUtils.lerp(this.position.x, targetX, Math.min(1, dt * 16));
    this.position.z = THREE.MathUtils.lerp(this.position.z, targetZ, Math.min(1, dt * 16));
    this.position.y += vy * dt;
    this.velocity.set(0, vy, 0);
    this.currentSpeed = Math.abs(vy);
    this.grounded = false;
    this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, 0, Math.min(1, dt * 10));
    this.accelState = Math.abs(vy) > 0.1 ? 'CRUISE' : 'IDLE';

    if (Math.abs(vy) > 0.25) {
      this.ladderStepAccum += Math.abs(vy) * dt;
      if (this.ladderStepAccum >= 0.48) {
        this.ladderStepAccum = 0;
        onFootstep?.(0.22);
      }
    }

    if (this.position.y >= lad.topY - 0.14 && climbInput > 0) {
      this.position.set(lad.topExitX, lad.topExitY + 0.02, lad.topExitZ);
      this.velocity.set(-lad.normalX * 2.4, 0, -lad.normalZ * 2.4);
      const res = collision.resolvePlayerCapsule(
        this.position,
        this.velocity,
        this.capsuleRadius,
        this.standingHeight,
        this.stepHeight,
        1 / 60,
        'player',
        PHYSICS_MASKS.CHARACTER_SOLID,
        this._moveResultScratch,
        AGENT_TRAVERSAL_PROFILES.player.maxSlopeDeg
      );
      this.lastMoveResult = res;
      this.grounded = true;
      this.isClimbingLadder = false;
      this.activeLadder = null;
      this.ladderCooldownSec = 0.4;
      onFootstep?.(0.34);
      return;
    }

    if (this.position.y <= lad.bottomY + 0.06 && climbInput < 0) {
      this.position.set(lad.bottomExitX, lad.bottomExitY, lad.bottomExitZ);
      this.velocity.set(lad.normalX * 1.4, 0, lad.normalZ * 1.4);
      const res = collision.resolvePlayerCapsule(
        this.position,
        this.velocity,
        this.capsuleRadius,
        this.standingHeight,
        this.stepHeight,
        1 / 60,
        'player',
        PHYSICS_MASKS.CHARACTER_SOLID,
        this._moveResultScratch,
        AGENT_TRAVERSAL_PROFILES.player.maxSlopeDeg
      );
      this.lastMoveResult = res;
      this.grounded = res.grounded;
      this.isClimbingLadder = false;
      this.activeLadder = null;
      this.ladderCooldownSec = 0.38;
      onFootstep?.(0.3);
      return;
    }

    this.position.y = THREE.MathUtils.clamp(this.position.y, lad.bottomY, lad.topY);
  }

  startVault(
    probe: VaultProbeResult,
    dirX: number,
    dirZ: number,
    onVaultFootstep?: () => void
  ): void {
    this.isVaulting = true;
    this.canVault = false;
    this.isSprinting = false;
    this.isSliding = false;
    this.isCrouching = true;
    this.grounded = false;
    this.airTimeSec = 0;
    this.vaultMode = probe.mode;
    this.vaultObstacleId = probe.obstacleId;
    this.vaultElapsed = 0;

    const dirLen = Math.hypot(dirX, dirZ) || 1;
    this.vaultDirX = dirX / dirLen;
    this.vaultDirZ = dirZ / dirLen;

    this.vaultStartX = this.position.x;
    this.vaultStartY = this.position.y;
    this.vaultStartZ = this.position.z;

    const holdAdvance = Math.max(0, probe.entryDistance - (this.capsuleRadius + 0.03));
    this.vaultHoldX = this.vaultStartX + this.vaultDirX * holdAdvance;
    this.vaultHoldZ = this.vaultStartZ + this.vaultDirZ * holdAdvance;
    this.vaultApexY = probe.obstacleTopY + 0.08;
    this.vaultLandX = probe.landX;
    this.vaultLandY = probe.landY;
    this.vaultLandZ = probe.landZ;
    this.vaultLandCrouched = probe.landCrouched;
    if (probe.mode === 'vault_over') {
      const targetClearDist =
        Math.hypot(probe.exitX - this.vaultHoldX, probe.exitZ - this.vaultHoldZ) +
        this.capsuleRadius +
        0.04;
      const totalDist = Math.hypot(this.vaultLandX - this.vaultHoldX, this.vaultLandZ - this.vaultHoldZ);
      const ratio =
        totalDist > 1e-4 ? Math.min(0.9, Math.max(0.65, targetClearDist / totalDist)) : 0.78;
      this.vaultClearX = THREE.MathUtils.lerp(this.vaultHoldX, this.vaultLandX, ratio);
      this.vaultClearZ = THREE.MathUtils.lerp(this.vaultHoldZ, this.vaultLandZ, ratio);
    } else {
      this.vaultClearX = this.vaultLandX;
      this.vaultClearZ = this.vaultLandZ;
    }

    const horizSpan = Math.hypot(this.vaultLandX - this.vaultStartX, this.vaultLandZ - this.vaultStartZ);
    this.vaultDuration = THREE.MathUtils.clamp(0.28 + horizSpan * 0.055, 0.34, 0.46);
    this.accelState = 'VAULTING';
    onVaultFootstep?.();
  }

  stepVault(
    dt: number,
    collision: CollisionWorld,
    forwardAxis: number,
    weaponMobilityFactor: number,
    onLandingSpring?: (impactVy: number) => void,
    onFootstep?: (vol: number) => void
  ): void {
    const p1 = 0.34;
    const p2 = this.vaultMode === 'mantle_on' ? 0.88 : 0.74;

    const curProgress = this.vaultElapsed / this.vaultDuration;
    if (curProgress < p1 && forwardAxis < -0.55) {
      this.cancelVault(collision);
      this.velocity.set(-this.vaultDirX * 1.2, Math.min(0, this.velocity.y), -this.vaultDirZ * 1.2);
      return;
    }

    const nextElapsed = this.vaultElapsed + dt;
    const nextProgress = Math.min(1, nextElapsed / this.vaultDuration);

    let tx = this.vaultLandX;
    let ty = this.vaultLandY;
    let tz = this.vaultLandZ;

    if (nextProgress <= p1) {
      const u = smoothstep01(nextProgress / p1);
      tx = THREE.MathUtils.lerp(this.vaultStartX, this.vaultHoldX, u);
      tz = THREE.MathUtils.lerp(this.vaultStartZ, this.vaultHoldZ, u);
      ty = THREE.MathUtils.lerp(this.vaultStartY, this.vaultApexY, u);
    } else if (nextProgress <= p2) {
      const u = smoothstep01((nextProgress - p1) / (p2 - p1));
      tx = THREE.MathUtils.lerp(this.vaultHoldX, this.vaultClearX, u);
      tz = THREE.MathUtils.lerp(this.vaultHoldZ, this.vaultClearZ, u);
      ty = this.vaultApexY;
    } else {
      const u = smoothstep01((nextProgress - p2) / Math.max(1e-4, 1 - p2));
      tx = THREE.MathUtils.lerp(this.vaultClearX, this.vaultLandX, u);
      tz = THREE.MathUtils.lerp(this.vaultClearZ, this.vaultLandZ, u);
      ty = THREE.MathUtils.lerp(this.vaultApexY, this.vaultLandY, u);
    }

    const safeDt = Math.max(1e-5, dt);
    this.velocity.set(
      (tx - this.position.x) / safeDt,
      (ty - this.position.y) / safeDt,
      (tz - this.position.z) / safeDt
    );

    const res = collision.resolvePlayerCapsule(
      this.position,
      this.velocity,
      this.capsuleRadius,
      VAULT_CAPSULE_HEIGHT,
      0,
      safeDt,
      'player',
      PHYSICS_MASKS.CHARACTER_SOLID,
      this._moveResultScratch,
      AGENT_TRAVERSAL_PROFILES.player.maxSlopeDeg
    );
    this.lastMoveResult = res;
    this.grounded = res.grounded;
    this.currentSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, 1, Math.min(1, dt * 16));

    const arcSin = Math.sin(nextProgress * Math.PI);
    this.vaultPitchOffset = -0.055 * arcSin;
    this.vaultRollOffset = 0.028 * arcSin;

    if (res.hitCeiling) {
      this.velocity.x *= 0.15;
      this.velocity.z *= 0.15;
      this.velocity.y = Math.min(0, this.velocity.y);
      this.cancelVault(collision);
      return;
    }
    if (res.hitWall) {
      const hitOtherBlocker = res.lastBlockerId !== null && res.lastBlockerId !== this.vaultObstacleId;
      if (hitOtherBlocker || nextProgress > p1) {
        this.velocity.x *= 0.25;
        this.velocity.z *= 0.25;
        this.velocity.y = Math.min(0, this.velocity.y);
        this.cancelVault(collision);
        return;
      }
    }

    this.vaultElapsed = nextElapsed;
    this.accelState = 'VAULTING';

    if (nextProgress >= 1) {
      const mode = this.vaultMode;
      const landCrouchFlag = this.vaultLandCrouched;
      this.isVaulting = false;
      this.vaultObstacleId = null;

      const mustCrouch =
        landCrouchFlag || !collision.canStandUp(this.position, this.capsuleRadius, this.standingHeight, 'player');
      this.isCrouching = mustCrouch;

      const carrySpeed = forwardAxis > 0.15 ? 4.4 * weaponMobilityFactor : 1.5;
      this.velocity.set(
        this.vaultDirX * carrySpeed,
        this.grounded ? 0 : -0.6,
        this.vaultDirZ * carrySpeed
      );
      this.currentSpeed = carrySpeed;
      onLandingSpring?.(mode === 'mantle_on' ? 3.2 : 5.2);
      onFootstep?.(0.36);
    }
  }

  update(
    dt: number,
    input: InputQueryPort,
    collision: CollisionWorld,
    isAds: boolean,
    weaponMobilityFactor: number,
    yaw: number,
    pitch: number,
    inVehicle: boolean,
    onLandingImpact: (impactVy: number) => void,
    onFootstep: (volume: number) => void,
    onStepUp: (stepDy: number) => void
  ): void {
    this.prevPosition.copy(this.position);

    if (!this.isVaulting) {
      this.vaultPitchOffset = THREE.MathUtils.lerp(this.vaultPitchOffset, 0, Math.min(1, dt * 14));
      this.vaultRollOffset = THREE.MathUtils.lerp(this.vaultRollOffset, 0, Math.min(1, dt * 14));
    }

    this.ladderCooldownSec = Math.max(0, this.ladderCooldownSec - dt);

    if (inVehicle) {
      this.handleVehicleOccupancy(collision);
      return;
    }

    const axes = input.getMoveAxes();
    this._fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this._right.set(Math.cos(yaw), 0, -Math.sin(yaw));

    if (this.tryClimbLadder(dt, input, collision, axes, pitch, onFootstep)) return;
    if (this.tryVaultStep(dt, collision, axes, weaponMobilityFactor, onLandingImpact, onFootstep)) {
      return;
    }
    if (this.tryEnterLadderFromWalk(collision, axes, onFootstep)) return;

    this.updateCrouchAndSlide(dt, input, collision, axes);
    const targetSpeed = this.updateSprintState(
      dt,
      input,
      axes,
      isAds,
      weaponMobilityFactor,
      collision
    );
    this.computeWishVector(axes);

    if (this.updateVaultAndJump(dt, input, collision, axes, onFootstep)) return;

    this.integrateMovement(dt, collision, targetSpeed, onLandingImpact, onFootstep, onStepUp);
  }

  /** Parked in a vehicle: cancel traversal states and hold still. */
  private handleVehicleOccupancy(collision: CollisionWorld): void {
    if (this.isVaulting) {
      this.cancelVault(collision);
    }
    if (this.isClimbingLadder) {
      this.dismountLadder(false);
    }
    this.canVault = false;
    this.canClimbLadder = false;
    this.currentSpeed = 0;
  }

  /** Climbing an attached ladder consumes the tick. */
  private tryClimbLadder(
    dt: number,
    input: InputQueryPort,
    collision: CollisionWorld,
    axes: { forward: number; right: number },
    pitch: number,
    onFootstep: (volume: number) => void
  ): boolean {
    if (this.isClimbingLadder) {
      this.canVault = false;
      this.canClimbLadder = false;
      this.stepLadderClimb(dt, input, collision, axes.forward, pitch, onFootstep);
      return true;
    }

    return false;
  }

  /** An in-progress vault consumes the tick. */
  private tryVaultStep(
    dt: number,
    collision: CollisionWorld,
    axes: { forward: number; right: number },
    weaponMobilityFactor: number,
    onLandingImpact: (impactVy: number) => void,
    onFootstep: (volume: number) => void
  ): boolean {
    if (this.isVaulting) {
      this.stepVault(
        dt,
        collision,
        axes.forward,
        weaponMobilityFactor,
        onLandingImpact,
        onFootstep
      );
      return true;
    }

    return false;
  }

  /** Walking into a ladder bottom attaches to it (distinct from the public tryMountLadder). */
  private tryEnterLadderFromWalk(
    collision: CollisionWorld,
    axes: { forward: number; right: number },
    onFootstep: (volume: number) => void
  ): boolean {
    const ladderCandidate =
      this.ladderCooldownSec <= 0
        ? collision.findMountableLadder(
            this.position.x,
            this.position.y,
            this.position.z,
            this._fwd.x,
            this._fwd.z,
            1.25
          )
        : null;
    this.canClimbLadder = ladderCandidate !== null;
    if (
      ladderCandidate &&
      ladderCandidate.entrySide === 'bottom' &&
      ladderCandidate.distance < 0.45 &&
      axes.forward > 0.35 &&
      !this.isSliding
    ) {
      this.attachToLadder(ladderCandidate.ladder, 'bottom', () => onFootstep(0.3));
      return true;
    }

    return false;
  }

  /** Crouch toggle, sprint-slide entry, and slide expiry. */
  private updateCrouchAndSlide(
    dt: number,
    input: InputQueryPort,
    collision: CollisionWorld,
    axes: { forward: number; right: number }
  ): void {
    const crouchHeld = input.isActionHeld('crouch');
    const crouchPressed = input.wasActionPressed('crouch') && !this.crouchPressSeenLastStep;
    this.crouchPressSeenLastStep = input.wasActionPressed('crouch');

    if (this.preferences.holdToCrouch) {
      this.updateHeldCrouch(crouchPressed, crouchHeld, collision, axes);
    } else if (crouchPressed) {
      if (this.isSprinting && this.grounded && !this.isSliding) {
        this.startSlide(axes);
      } else if (this.isCrouching) {
        if (collision.canStandUp(this.position, this.capsuleRadius, this.standingHeight, 'player')) {
          this.isCrouching = false;
        }
      } else {
        this.isCrouching = true;
      }
    }
    this.crouchHeldLastStep = crouchHeld;

    if (this.isSliding) {
      this.slideTimer -= dt;
      if (this.slideTimer <= 0) {
        this.isSliding = false;
        if (!collision.canStandUp(this.position, this.capsuleRadius, this.standingHeight, 'player')) {
          this.isCrouching = true;
        }
      }
    }

  }

  /**
   * Hold-mode crouch: crouch while the key is down, stand on release only when the capsule fits.
   * Releasing under a ceiling keeps the player crouched instead of teleporting the capsule up
   * through the geometry.
   */
  private updateHeldCrouch(
    crouchPressed: boolean,
    crouchHeld: boolean,
    collision: CollisionWorld,
    axes: { forward: number; right: number }
  ): void {
    if (crouchPressed) {
      this.crouchReleasePending = false;
      if (this.isSprinting && this.grounded && !this.isSliding) {
        this.startSlide(axes);
      } else {
        this.isCrouching = true;
      }
      return;
    }

    if (this.crouchHeldLastStep && !crouchHeld) {
      this.crouchReleasePending = true;
    }
    if (crouchHeld) {
      // Hold is authoritative. A sprint (or a jump) can stand the player up mid-hold; crouch
      // again as soon as that is over instead of leaving a held key with a standing player.
      if (!this.isSprinting && !this.isCrouching) this.isCrouching = true;
      return;
    }
    if (!this.crouchReleasePending) return;

    // A slide owns the stance until it ends; stand up on the first tick after it does.
    if (this.isSliding) return;
    if (this.isCrouching) {
      this.isCrouching = !collision.canStandUp(
        this.position,
        this.capsuleRadius,
        this.standingHeight,
        'player'
      );
    }
    // Stay armed while a ceiling still blocks the stand-up: a held crouch means "crouched only
    // while held", so the player stands the moment the clearance returns.
    this.crouchReleasePending = this.isCrouching;
  }

  /** Sprint-slide entry shared by both crouch modes. */
  private startSlide(axes: { forward: number; right: number }): void {
    this.isSliding = true;
    this.slideTimer = 0.62;
    this.slideDir
      .set(0, 0, 0)
      .addScaledVector(this._fwd, axes.forward > 0.1 ? axes.forward : 1)
      .addScaledVector(this._right, axes.right * 0.65);
    if (this.slideDir.lengthSq() > 0.001) {
      this.slideDir.normalize();
    } else {
      this.slideDir.copy(this._fwd);
    }
    this.isCrouching = true;
  }

  /** Sprint intent, crouch blend, and the speed target for this tick. */
  private updateSprintState(
    dt: number,
    input: InputQueryPort,
    axes: { forward: number; right: number },
    isAds: boolean,
    weaponMobilityFactor: number,
    collision: CollisionWorld
  ): number {
    const isFiringOrAiming =
      isAds ||
      input.isActionHeld('ads') ||
      input.isActionHeld('fire') ||
      input.wasActionPressed('fire');

    const sprintPressed = input.wasActionPressed('sprint');
    const freshSprintPress = sprintPressed && !this.sprintPressSeenLastStep;
    this.sprintPressSeenLastStep = sprintPressed;

    let sprintIntent: boolean;
    if (this.preferences.holdToSprint) {
      sprintIntent = input.isActionHeld('sprint');
    } else {
      if (freshSprintPress) {
        this.sprintToggleLatched = !this.sprintToggleLatched;
      }
      sprintIntent = this.sprintToggleLatched;
    }

    // Intent is filtered by every movement gate below: a latched toggle must never force a sprint
    // that aiming, firing, sliding, or a blocked stand-up rejects. The latch itself survives.
    let wantsSprint =
      sprintIntent &&
      axes.forward > 0.38 &&
      Math.abs(axes.right) <= axes.forward * 1.08 &&
      !isFiringOrAiming &&
      !this.isSliding;
    if (wantsSprint && this.isCrouching) {
      if (collision.canStandUp(this.position, this.capsuleRadius, this.standingHeight, 'player')) {
        this.isCrouching = false;
      } else {
        wantsSprint = false;
      }
    }
    this.isSprinting = wantsSprint;

    this.crouchBlend = THREE.MathUtils.lerp(
      this.crouchBlend,
      this.isCrouching || this.isSliding ? 1 : 0,
      Math.min(1, dt * 12)
    );

    const baseWalk = 6.2 * weaponMobilityFactor;
    const targetSpeed = this.isSliding
      ? 12.2
      : this.isSprinting
        ? 9.6 * weaponMobilityFactor
        : this.isCrouching
          ? 3.7 * weaponMobilityFactor
          : isAds
            ? baseWalk * 0.65
            : baseWalk;

    return targetSpeed;
  }

  /** Builds the horizontal wish direction (slide direction while sliding). */
  private computeWishVector(axes: { forward: number; right: number }): void {
    if (this.isSliding) {
      this._wish
        .copy(this.slideDir)
        .addScaledVector(this._right, axes.right * 0.42)
        .normalize();
    } else {
      this._wish
        .set(0, 0, 0)
        .addScaledVector(this._fwd, axes.forward)
        .addScaledVector(this._right, axes.right);
      const wishMag = this._wish.length();
      if (wishMag > 1) {
        this._wish.divideScalar(wishMag);
      }
    }

  }

  /** Vault probing plus the jump/vault decision. Returns true when a vault started. */
  private updateVaultAndJump(
    dt: number,
    input: InputQueryPort,
    collision: CollisionWorld,
    axes: { forward: number; right: number },
    onFootstep: (volume: number) => void
  ): boolean {
    const wishMagHoriz = Math.hypot(this._wish.x, this._wish.z);
    const probeDirX = wishMagHoriz > 0.15 ? this._wish.x / wishMagHoriz : this._fwd.x;
    const probeDirZ = wishMagHoriz > 0.15 ? this._wish.z / wishMagHoriz : this._fwd.z;
    const facingDot = probeDirX * this._fwd.x + probeDirZ * this._fwd.z;
    const forwardVel = this.velocity.x * this._fwd.x + this.velocity.z * this._fwd.z;
    const hasForwardApproach =
      (axes.forward > 0.15 && facingDot >= 0.45) || (forwardVel > 0.8 && facingDot >= 0.45);

    const jumpPressed = input.wasActionPressed('jump');
    const onActiveSlope = Boolean(this.lastMoveResult?.activeSlopeId);
    const eligibleToVault =
      !this.isSliding &&
      !onActiveSlope &&
      (this.grounded || this.velocity.y > -5.5) &&
      facingDot >= 0.45;

    if (!eligibleToVault) {
      this.canVault = false;
      this.vaultProbeCooldownSec = 0;
    } else if (jumpPressed && hasForwardApproach) {
      this.vaultProbeCooldownSec = 0.08;
      this.canVault = collision.probeVaultObstacle(
        this.position,
        probeDirX,
        probeDirZ,
        this.capsuleRadius,
        this.standingHeight,
        this._vaultProbeScratch
      );
    } else {
      this.vaultProbeCooldownSec -= dt;
      if (this.vaultProbeCooldownSec <= 0) {
        this.vaultProbeCooldownSec = 0.1;
        this.canVault = collision.probeVaultObstacle(
          this.position,
          probeDirX,
          probeDirZ,
          this.capsuleRadius,
          this.standingHeight,
          this._vaultProbeScratch
        );
      }
    }

    if (jumpPressed) {
      if (this.canVault && hasForwardApproach && this._vaultProbeScratch.canVault) {
        this.startVault(this._vaultProbeScratch, probeDirX, probeDirZ, () => onFootstep(0.35));
        return true;
      }
      if (this.grounded) {
        if (collision.canStandUp(this.position, this.capsuleRadius, this.standingHeight + 0.05, 'player')) {
          this.velocity.y = 7.4;
          this.lastJumpImpulse = 7.4;
          this.grounded = false;
          this.isCrouching = false;
          this.isSliding = false;
        }
      }
    }

    return false;
  }

  /** Horizontal acceleration, gravity, capsule resolve, landing and state classification. */
  private integrateMovement(
    dt: number,
    collision: CollisionWorld,
    targetSpeed: number,
    onLandingImpact: (impactVy: number) => void,
    onFootstep: (volume: number) => void,
    onStepUp: (stepDy: number) => void
  ): void {
    const hasWish = this._wish.lengthSq() > 0.0001;
    const accel = this.grounded ? (hasWish ? 28 : 20) : 6;
    const prevHoriz = Math.hypot(this.velocity.x, this.velocity.z);
    const targetVx = this._wish.x * targetSpeed;
    const targetVz = this._wish.z * targetSpeed;
    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVx, Math.min(1, dt * accel));
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVz, Math.min(1, dt * accel));

    const wasGrounded = this.grounded;
    const preStepVy = this.velocity.y;

    this.velocity.y -= 21.5 * dt;

    const preStepY = this.position.y;
    const capsuleHeight = this.isSliding
      ? 0.95
      : this.isCrouching
        ? this.crouchedHeight
        : this.standingHeight;
    const res = collision.resolvePlayerCapsule(
      this.position,
      this.velocity,
      this.capsuleRadius,
      capsuleHeight,
      this.stepHeight,
      dt,
      'player',
      undefined,
      this._moveResultScratch,
      AGENT_TRAVERSAL_PROFILES.player.maxSlopeDeg
    );
    this.grounded = res.grounded;
    this.lastMoveResult = res;

    if (res.steppedUp) {
      const stepDy = this.position.y - preStepY;
      if (stepDy > 0.015 && stepDy <= this.stepHeight + 0.08) {
        onStepUp(stepDy);
      }
    }

    if (!wasGrounded && this.grounded) {
      const impactVy = Math.abs(preStepVy);
      this.lastLandImpulse = Number(impactVy.toFixed(2));
      onLandingImpact(impactVy);
      if (impactVy > 6) {
        onFootstep(0.4);
      }
      this.airTimeSec = 0;
    } else if (!this.grounded) {
      this.airTimeSec += dt;
    }

    this.currentSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (!this.grounded) {
      this.accelState = 'AIRBORNE';
    } else if (this.isSliding) {
      this.accelState = 'SLIDING';
    } else if (!hasWish && this.currentSpeed < 0.25) {
      this.accelState = 'IDLE';
    } else if (!hasWish) {
      this.accelState = 'DECELERATING';
    } else if (this.currentSpeed < targetSpeed * 0.88 && this.currentSpeed >= prevHoriz) {
      this.accelState = 'ACCELERATING';
    } else {
      this.accelState = 'CRUISE';
    }  }
}
