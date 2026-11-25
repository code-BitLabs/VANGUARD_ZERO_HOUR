import * as THREE from 'three';
import type { InputQueryPort } from '@/src/gameplay/contracts/GameplayPorts';
import type { CharacterMoveResult } from '@/src/physics/contracts/PhysicsTypes';
import type { WeaponRecoilSignature } from '@/src/gameplay/combat/CombatFeedbackDirector';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';

export interface PlayerCameraRigConfig {
  standingEyeHeight: number;
  crouchEyeHeight: number;
  slideEyeHeight: number;
}

export interface RecoilStateSnapshot {
  pitchOffset: number;
  yawOffset: number;
  pitchVel: number;
  yawVel: number;
  rollKick: number;
  fovKick: number;
  burstShotIndex: number;
}

export class PlayerCameraRig {
  public trauma = 0;
  public currentShakeX = 0;
  public currentShakeY = 0;
  public damageFlash = 0;

  public recoilPitchOffset = 0;
  public recoilYawOffset = 0;
  public recoilPitchVel = 0;
  public recoilYawVel = 0;
  public recoilStiffness = 175;
  public recoilDamping = 22;
  public cameraRollKick = 0;
  public cameraFovKick = 0;
  public recoilRollSign = 1;
  public burstShotIndex = 0;
  public timeSinceLastShot = 10;

  public landCompressionOffset = 0;
  public landSpringVel = 0;
  public eyeStepOffset = 0;

  public bobTime = 0;
  public activeHeadBobIntensity = 1.0;
  public cameraShakeScale = 1.0;
  public reducedMotion = false;

  private readonly _interpPos = new THREE.Vector3();
  private readonly _camEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(public readonly config: PlayerCameraRigConfig = {
    standingEyeHeight: 1.62,
    crouchEyeHeight: 1.05,
    slideEyeHeight: 0.85,
  }) {}

  setMotionSettings(cameraShakeScale: number, reducedMotion: boolean): void {
    this.cameraShakeScale = Math.max(
      0,
      Math.min(1.5, Number.isFinite(cameraShakeScale) ? cameraShakeScale : 1.0)
    );
    this.reducedMotion = Boolean(reducedMotion);
  }

  addCameraShake(amount: number): void {
    const motionMul = this.reducedMotion ? 0.35 : 1.0;
    const scaled = amount * this.cameraShakeScale * motionMul;
    if (scaled > 0) {
      this.trauma = Math.min(1, this.trauma + scaled);
    }
  }

  addSuppressionTrauma(intensity: number): void {
    const motionMul = this.reducedMotion ? 0.35 : 1.0;
    const scaledTrauma = intensity * 0.06 * this.cameraShakeScale * motionMul;
    if (scaledTrauma > 0) {
      this.trauma = Math.min(0.24, this.trauma + scaledTrauma);
    }
  }

  addRecoilKick(
    pitchKick: number,
    yawKick: number,
    isCrouching: boolean,
    signature?: WeaponRecoilSignature,
    isAds = false,
    motionScale = 1.0
  ): void {
    const stanceScale = isCrouching ? 0.78 : 1.0;
    const clampedMotion = Math.max(0, Math.min(1.2, motionScale));
    this.burstShotIndex = this.timeSinceLastShot < 0.34 ? this.burstShotIndex + 1 : 0;
    this.timeSinceLastShot = 0;

    const firstShotMult =
      this.burstShotIndex === 0 && signature ? signature.firstShotMultiplier : 1.0;
    const verticalBias = signature ? signature.verticalClimbBias : 1.0;

    const pitchImpulse = pitchKick * stanceScale * firstShotMult * verticalBias;
    const yawImpulse = yawKick * stanceScale;

    this.recoilStiffness =
      (signature ? signature.springStiffness : 175) +
      (isAds ? (signature ? signature.adsStiffnessBonus : 40) : 0);
    this.recoilDamping =
      (signature ? signature.springDamping : 22) * (isCrouching ? 1.15 : 1.0);

    this.recoilPitchOffset = Math.min(0.32, this.recoilPitchOffset + pitchImpulse * 0.52);
    this.recoilPitchVel = Math.min(3.8, this.recoilPitchVel + pitchImpulse * 8.2);
    this.recoilYawOffset = THREE.MathUtils.clamp(
      this.recoilYawOffset + yawImpulse * 0.55,
      -0.22,
      0.22
    );
    this.recoilYawVel = THREE.MathUtils.clamp(
      this.recoilYawVel + yawImpulse * 7.2,
      -3.0,
      3.0
    );

    if (clampedMotion > 0) {
      this.recoilRollSign = -this.recoilRollSign;
      const rollMag = (signature ? signature.rollKickRad : 0.008) * (isAds ? 0.55 : 1.0);
      this.cameraRollKick = THREE.MathUtils.clamp(
        this.cameraRollKick + rollMag * this.recoilRollSign * clampedMotion,
        -0.06,
        0.06
      );
      const fovMag = (signature ? signature.fovPunchDeg : 0.5) * (isAds ? 0.45 : 1.0);
      this.cameraFovKick = Math.min(3.2, this.cameraFovKick + fovMag * clampedMotion);
      this.trauma = Math.min(1, this.trauma + pitchImpulse * 2.8 * clampedMotion);
    }
  }

  getRecoilState(): RecoilStateSnapshot {
    return {
      pitchOffset: this.recoilPitchOffset,
      yawOffset: this.recoilYawOffset,
      pitchVel: this.recoilPitchVel,
      yawVel: this.recoilYawVel,
      rollKick: this.cameraRollKick,
      fovKick: this.cameraFovKick,
      burstShotIndex: this.burstShotIndex,
    };
  }

  applyLookInput(
    input: InputQueryPort,
    isAds: boolean,
    touchAimFrictionScale: number,
    dt: number,
    currentYaw: number,
    currentPitch: number
  ): { yaw: number; pitch: number } {
    const { yawDelta, pitchDelta } = input.consumeLookDelta(isAds, touchAimFrictionScale, dt);
    if (!Number.isFinite(yawDelta) || !Number.isFinite(pitchDelta)) {
      return { yaw: currentYaw, pitch: currentPitch };
    }

    let nextYaw = currentYaw - yawDelta;
    let remainingPitchDelta = pitchDelta;
    if (remainingPitchDelta > 0 && this.recoilPitchOffset > 0) {
      const absorbed = Math.min(this.recoilPitchOffset, remainingPitchDelta);
      this.recoilPitchOffset -= absorbed;
      if (this.recoilPitchVel > 0) {
        this.recoilPitchVel = Math.max(0, this.recoilPitchVel - absorbed * 18);
      }
      remainingPitchDelta -= absorbed;
    }
    const nextPitch = Math.max(-1.42, Math.min(1.42, currentPitch - remainingPitchDelta));
    return { yaw: nextYaw, pitch: nextPitch };
  }

  tickSpringsAndShake(dt: number, rng: SimulationRng): void {
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.5);
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const shake = this.trauma * this.trauma * 0.035;
    this.currentShakeX = shake > 0 ? (rng.next() - 0.5) * shake : 0;
    this.currentShakeY = shake > 0 ? (rng.next() - 0.5) * shake : 0;

    this.timeSinceLastShot = Math.min(10, this.timeSinceLastShot + dt);
    const [nextPitch, nextPitchVel] = this.stepAnalyticalSpring(
      this.recoilPitchOffset,
      this.recoilPitchVel,
      this.recoilStiffness,
      this.recoilDamping,
      dt
    );
    this.recoilPitchOffset = THREE.MathUtils.clamp(nextPitch, -0.06, 0.34);
    this.recoilPitchVel = nextPitchVel;

    const [nextYaw, nextYawVel] = this.stepAnalyticalSpring(
      this.recoilYawOffset,
      this.recoilYawVel,
      this.recoilStiffness * 1.12,
      this.recoilDamping * 1.15,
      dt
    );
    this.recoilYawOffset = THREE.MathUtils.clamp(nextYaw, -0.24, 0.24);
    this.recoilYawVel = nextYawVel;

    const kickDecay = Math.exp(-16 * dt);
    this.cameraRollKick *= kickDecay;
    if (Math.abs(this.cameraRollKick) < 1e-4) this.cameraRollKick = 0;
    this.cameraFovKick *= Math.exp(-18 * dt);
    if (Math.abs(this.cameraFovKick) < 1e-3) this.cameraFovKick = 0;

    this.tickLandingSpring(dt);
  }

  triggerLandingSpring(impactVy: number): void {
    const motionScale = this.reducedMotion ? 0.35 : Math.max(0.2, this.cameraShakeScale);
    const mag = Math.min(0.22, Math.max(0.035, impactVy * 0.016)) * motionScale;
    this.landCompressionOffset = Math.max(-0.22, this.landCompressionOffset - mag * 0.45);
    this.landSpringVel = Math.max(-3.4, this.landSpringVel - mag * 14.5);
  }

  tickLandingSpring(dt: number): void {
    const subSteps = dt > 0.025 ? 2 : 1;
    const subDt = dt / subSteps;
    const stiffness = 360;
    const damping = 27.3;
    for (let s = 0; s < subSteps; s++) {
      const accel = -stiffness * this.landCompressionOffset - damping * this.landSpringVel;
      this.landSpringVel += accel * subDt;
      this.landCompressionOffset += this.landSpringVel * subDt;
    }
    this.landCompressionOffset = THREE.MathUtils.clamp(this.landCompressionOffset, -0.26, 0.06);
    if (Math.abs(this.landCompressionOffset) < 1e-4 && Math.abs(this.landSpringVel) < 1e-4) {
      this.landCompressionOffset = 0;
      this.landSpringVel = 0;
    }
  }

  private stepAnalyticalSpring(
    x: number,
    v: number,
    stiffness: number,
    damping: number,
    dt: number
  ): [number, number] {
    if (Math.abs(x) < 1e-5 && Math.abs(v) < 1e-5) {
      return [0, 0];
    }
    const gamma = damping * 0.5;
    const disc = gamma * gamma - stiffness;
    let nx: number;
    let nv: number;
    if (disc < -1e-6) {
      const wd = Math.sqrt(-disc);
      const decay = Math.exp(-gamma * dt);
      const cos = Math.cos(wd * dt);
      const sin = Math.sin(wd * dt);
      nx = decay * (x * cos + ((v + gamma * x) / wd) * sin);
      nv = decay * (v * cos - ((gamma * v + stiffness * x) / wd) * sin);
    } else if (Math.abs(disc) <= 1e-6) {
      const decay = Math.exp(-gamma * dt);
      nx = decay * (x + (v + gamma * x) * dt);
      nv = decay * (v - (gamma * v + stiffness * x) * dt);
    } else {
      const s = Math.sqrt(disc);
      const r1 = -gamma + s;
      const r2 = -gamma - s;
      const c1 = (v - r2 * x) / (r1 - r2);
      const c2 = x - c1;
      const e1 = Math.exp(r1 * dt);
      const e2 = Math.exp(r2 * dt);
      nx = c1 * e1 + c2 * e2;
      nv = c1 * r1 * e1 + c2 * r2 * e2;
    }
    if (Math.abs(nx) < 1e-5 && Math.abs(nv) < 1e-5) {
      return [0, 0];
    }
    return [nx, nv];
  }

  syncCamera(
    camera: THREE.PerspectiveCamera,
    position: THREE.Vector3,
    prevPosition: THREE.Vector3,
    yaw: number,
    pitch: number,
    baseFov: number,
    adsFov: number,
    isAds: boolean,
    dt: number,
    alpha = 1,
    isSliding = false,
    crouchBlend = 0,
    isVaulting = false,
    isSprinting = false,
    currentSpeed = 0,
    grounded = true,
    lastMoveResult: CharacterMoveResult | null = null,
    vaultRollOffset = 0,
    vaultPitchOffset = 0
  ): void {
    const safeDt = Math.max(0.001, Math.min(dt, 0.05));
    const clampedAlpha = Math.max(0, Math.min(1, alpha));
    const targetEye = isSliding
      ? this.config.slideEyeHeight
      : THREE.MathUtils.lerp(this.config.standingEyeHeight, this.config.crouchEyeHeight, crouchBlend);
    const bobMotionScale = this.activeHeadBobIntensity * (this.reducedMotion ? 0.45 : 1.0);
    const bobOffset =
      grounded && !isVaulting && currentSpeed > 1.2 && !isAds
        ? Math.sin(this.bobTime) * 0.045 * bobMotionScale
        : 0;
    let sx = this.currentShakeX;
    const sy = this.currentShakeY;

    if (lastMoveResult?.hitHorizontal) {
      sx = 0;
    }

    this.eyeStepOffset *= Math.exp(-18 * safeDt);
    if (Math.abs(this.eyeStepOffset) < 0.0008) {
      this.eyeStepOffset = 0;
    }

    if (clampedAlpha >= 0.999 || prevPosition.distanceToSquared(position) > 9.0) {
      this._interpPos.copy(position);
    } else {
      this._interpPos.lerpVectors(prevPosition, position, clampedAlpha);
    }

    camera.position.set(
      this._interpPos.x + sx,
      this._interpPos.y + targetEye + bobOffset + sy + this.landCompressionOffset + this.eyeStepOffset,
      this._interpPos.z
    );

    const slideRoll = isSliding ? -0.05 * (this.reducedMotion ? 0.4 : 1.0) : 0;
    const rollOffset = slideRoll + vaultRollOffset + this.cameraRollKick;
    this._camEuler.set(
      Math.max(-1.45, Math.min(1.45, pitch + this.recoilPitchOffset + vaultPitchOffset)),
      yaw + this.recoilYawOffset,
      rollOffset,
      'YXZ'
    );
    camera.quaternion.setFromEuler(this._camEuler);

    const baseTargetFov = isAds
      ? adsFov
      : isVaulting
        ? Math.min(106, baseFov + 3)
        : isSprinting
          ? Math.min(106, baseFov + 5)
          : baseFov;
    const targetFov = Math.min(108, baseTargetFov + this.cameraFovKick);
    const fovBlend = 1 - Math.exp(-14 * safeDt);
    const nextFov = THREE.MathUtils.lerp(camera.fov, targetFov, fovBlend);
    if (Math.abs(nextFov - camera.fov) > 0.04) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
  }

  getEyePosition(position: THREE.Vector3, isSliding: boolean, crouchBlend: number, out: THREE.Vector3): THREE.Vector3 {
    const eyeH = isSliding
      ? this.config.slideEyeHeight
      : THREE.MathUtils.lerp(this.config.standingEyeHeight, this.config.crouchEyeHeight, crouchBlend);
    return out.set(position.x, position.y + eyeH, position.z);
  }

  reset(): void {
    this.recoilPitchOffset = 0;
    this.recoilYawOffset = 0;
    this.recoilPitchVel = 0;
    this.recoilYawVel = 0;
    this.cameraRollKick = 0;
    this.cameraFovKick = 0;
    this.recoilRollSign = 1;
    this.burstShotIndex = 0;
    this.timeSinceLastShot = 10;
    this.trauma = 0;
    this.currentShakeX = 0;
    this.currentShakeY = 0;
    this.damageFlash = 0;
    this.landCompressionOffset = 0;
    this.landSpringVel = 0;
    this.eyeStepOffset = 0;
    this.bobTime = 0;
  }
}
