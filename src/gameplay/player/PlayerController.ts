import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import type { IResettable } from '@/src/core/contracts/IResettable';
import type { InputQueryPort } from '@/src/gameplay/contracts/GameplayPorts';
import type { GameplayPreferences } from '@/src/gameplay/contracts/GameplayPorts';
import {
  VAULT_CAPSULE_HEIGHT,
  VaultProbeResult,
} from '@/src/physics/solvers/CollisionSystem';
import { formatCollisionLayer, PHYSICS_MASKS } from '@/src/physics/contracts/PhysicsLayers';
import type { CharacterMoveResult, PhysicsBodyInspectorRow } from '@/src/physics/contracts/PhysicsTypes';
import { AGENT_TRAVERSAL_PROFILES } from '@/src/navigation/AgentTraversalProfile';
import { CollisionWorld, LadderVolume } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import {
  DifficultyCombatProfile,
  PlayerHitZone,
} from '@/src/schemas/combat.schema';
import type { WeaponRecoilSignature } from '@/src/gameplay/combat/CombatFeedbackDirector';
import type { PlayerMovementTelemetry } from '@/src/core/contracts/telemetry';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import { PlayerCameraRig, RecoilStateSnapshot } from './PlayerCameraRig';
import { PlayerMotor } from './PlayerMotor';

export interface PlayerHitboxVolumes {
  stance: 'standing' | 'crouching' | 'sliding';
  totalHeight: number;
  headCenter: THREE.Vector3;
  headRadius: number;
  upperTorsoMin: THREE.Vector3;
  upperTorsoMax: THREE.Vector3;
  lowerBodyMin: THREE.Vector3;
  lowerBodyMax: THREE.Vector3;
}

export interface PlayerVisibilitySamplePoints {
  head: THREE.Vector3;
  chest: THREE.Vector3;
  pelvis: THREE.Vector3;
  leftShoulder: THREE.Vector3;
  rightShoulder: THREE.Vector3;
}

export class PlayerController implements IResettable {
  public readonly motor = new PlayerMotor();
  public readonly cameraRig = new PlayerCameraRig();

  public readonly position: THREE.Vector3 = this.motor.position;
  public readonly prevPosition: THREE.Vector3 = this.motor.prevPosition;
  public readonly velocity: THREE.Vector3 = this.motor.velocity;

  public yaw = 0;
  public pitch = 0;

  public get grounded(): boolean {
    return this.motor.grounded;
  }
  public set grounded(val: boolean) {
    this.motor.grounded = val;
  }

  public get isSprinting(): boolean {
    return this.motor.isSprinting;
  }
  public set isSprinting(val: boolean) {
    this.motor.isSprinting = val;
  }

  public get isCrouching(): boolean {
    return this.motor.isCrouching;
  }
  public set isCrouching(val: boolean) {
    this.motor.isCrouching = val;
  }

  public get isSliding(): boolean {
    return this.motor.isSliding;
  }
  public set isSliding(val: boolean) {
    this.motor.isSliding = val;
  }

  public get isVaulting(): boolean {
    return this.motor.isVaulting;
  }
  public set isVaulting(val: boolean) {
    this.motor.isVaulting = val;
  }

  public get canVault(): boolean {
    return this.motor.canVault;
  }
  public set canVault(val: boolean) {
    this.motor.canVault = val;
  }

  public get isClimbingLadder(): boolean {
    return this.motor.isClimbingLadder;
  }
  public set isClimbingLadder(val: boolean) {
    this.motor.isClimbingLadder = val;
  }

  public get canClimbLadder(): boolean {
    return this.motor.canClimbLadder;
  }
  public set canClimbLadder(val: boolean) {
    this.motor.canClimbLadder = val;
  }

  public get activeLadder(): LadderVolume | null {
    return this.motor.activeLadder;
  }
  public set activeLadder(val: LadderVolume | null) {
    this.motor.activeLadder = val;
  }

  public get currentSpeed(): number {
    return this.motor.currentSpeed;
  }
  public set currentSpeed(val: number) {
    this.motor.currentSpeed = val;
  }

  public health = 100;
  public maxHealth = 100;
  public armor = 100;
  public maxArmor = 100;
  public armorAbsorption = 0.55;
  public hpRegenDelaySec = 4.0;
  public hpRegenRatePerSec = 11;
  public hpRegenCap = 85;
  public spawnGraceDurationSec = 0;
  public spawnProtectionRemainingSec = 0;
  public isRegenerating = false;
  public touchAimFrictionScale = 1.0;
  public onHealthRegenerated: ((amount: number) => void) | null = null;
  public onDamageArc: ((relAngleRad: number, intensity: number) => void) | null = null;
  public grenades = 3;

  public alive = true;
  public suppressionLevel = 0;

  private timeSinceDamage = 10;
  private incomingDamageScale = 1.0;
  private lastArmorAbsorbed = 0;
  private lastHealthLost = 0;
  private appliedExplosionIds = new Set<number>();
  private lastShotIdApplied = -1;

  private occupiedVehicleColliderId: string | null = null;
  private occupiedVehicleDamageHandler:
    | ((amount: number) => { hullDestroyed: boolean; residualPlayerDamage: number })
    | null = null;

  private lastSoundEmitTime = -10;
  private lastSoundEmitRadius = 0;

  private readonly standingHeight = AGENT_TRAVERSAL_PROFILES.player.standingHeight;

  private readonly _hitboxVolumes: PlayerHitboxVolumes = {
    stance: 'standing',
    totalHeight: AGENT_TRAVERSAL_PROFILES.player.standingHeight,
    headCenter: new THREE.Vector3(),
    headRadius: 0.21,
    upperTorsoMin: new THREE.Vector3(),
    upperTorsoMax: new THREE.Vector3(),
    lowerBodyMin: new THREE.Vector3(),
    lowerBodyMax: new THREE.Vector3(),
  };

  private readonly _samplePoints: PlayerVisibilitySamplePoints = {
    head: new THREE.Vector3(),
    chest: new THREE.Vector3(),
    pelvis: new THREE.Vector3(),
    leftShoulder: new THREE.Vector3(),
    rightShoulder: new THREE.Vector3(),
  };

  public rng: SimulationRng = new SimulationRng(54321);

  constructor(private readonly audio: AudioManager) {}

  setIncomingDamageScale(scale: number): void {
    this.incomingDamageScale = Math.max(0.5, Math.min(2.5, scale));
  }

  setMotionSettings(cameraShakeScale: number, reducedMotion: boolean): void {
    this.cameraRig.setMotionSettings(cameraShakeScale, reducedMotion);
  }

  setDifficultyProfile(profile: DifficultyCombatProfile): void {
    this.maxHealth = profile.playerMaxHealth;
    this.maxArmor = profile.playerMaxArmor;
    this.armorAbsorption = profile.armorAbsorption;
    this.hpRegenDelaySec = profile.hpRegenDelaySec;
    this.hpRegenRatePerSec = profile.hpRegenRatePerSec;
    this.hpRegenCap = profile.hpRegenCap;
    this.spawnGraceDurationSec = profile.playerSpawnGraceSec;
    this.health = Math.min(this.health, this.maxHealth);
    this.armor = Math.min(this.armor, this.maxArmor);
  }

  isSpawnProtected(): boolean {
    return this.spawnProtectionRemainingSec > 0;
  }

  getSpawnProtectionRemainingSec(): number {
    return this.spawnProtectionRemainingSec;
  }

  setOccupiedVehicleShield(
    colliderId: string | null,
    handler: ((amount: number) => { hullDestroyed: boolean; residualPlayerDamage: number }) | null
  ): void {
    this.occupiedVehicleColliderId = colliderId;
    this.occupiedVehicleDamageHandler = handler;
  }

  isOccupyingVehicle(): boolean {
    return this.occupiedVehicleColliderId !== null && this.occupiedVehicleDamageHandler !== null;
  }

  getOccupiedVehicleColliderId(): string | null {
    return this.occupiedVehicleColliderId;
  }

  spawn(x: number, y: number, z: number, yaw = 0, collision?: CollisionWorld): void {
    this.motor.spawn(x, y, z, collision);
    this.yaw = yaw;
    this.pitch = 0;
    this.resetAcousticState();
    this.cameraRig.eyeStepOffset = 0;
    this.health = this.maxHealth;
    this.armor = this.maxArmor;
    this.spawnProtectionRemainingSec = this.spawnGraceDurationSec;
    this.isRegenerating = false;
    this.touchAimFrictionScale = 1.0;
    this.grenades = 3;
    // Telemetry sequence ids restart at 0 on checkpoint restore, so stale dedup entries would make the
    // player immune to every explosion whose id collides with one seen before the restart.
    this.appliedExplosionIds.clear();
    this.lastShotIdApplied = -1;
    this.alive = true;
    this.timeSinceDamage = 10;
  }

  getLastMoveResult(): CharacterMoveResult | null {
    return this.motor.lastMoveResult;
  }

  /** Applies hold/toggle preferences to the motor. The engine owns the controller, not the store. */
  setPreferences(preferences: GameplayPreferences): void {
    this.motor.setPreferences(preferences);
  }

  getActiveCapsuleDimensions(): { radius: number; height: number } {
    return this.motor.getActiveCapsuleDimensions();
  }

  applyCheckpointVitals(health: number, armor: number): void {
    this.health = Math.min(this.maxHealth, Math.max(1, health));
    this.armor = Math.min(this.maxArmor, Math.max(0, armor));
    this.alive = true;
  }

  restoreHealthAndArmor(hpDelta: number, armorDelta: number): { hpAdded: number; armorAdded: number } {
    const beforeHp = this.health;
    const beforeArmor = this.armor;
    this.health = Math.min(this.maxHealth, this.health + Math.max(0, hpDelta));
    this.armor = Math.min(this.maxArmor, this.armor + Math.max(0, armorDelta));
    return {
      hpAdded: Number((this.health - beforeHp).toFixed(2)),
      armorAdded: Number((this.armor - beforeArmor).toFixed(2)),
    };
  }

  resupplyGrenades(count: number, maxCap = 4): number {
    const before = this.grenades;
    this.grenades = Math.min(maxCap, this.grenades + Math.max(0, count));
    return Math.max(0, this.grenades - before);
  }

  addRecoilKick(
    pitchKick: number,
    yawKick: number,
    signature?: WeaponRecoilSignature,
    isAds = false,
    motionScale = 1.0
  ): void {
    this.cameraRig.addRecoilKick(
      pitchKick,
      yawKick,
      this.motor.isCrouching,
      signature,
      isAds,
      motionScale
    );
  }

  getRecoilState(): RecoilStateSnapshot {
    return this.cameraRig.getRecoilState();
  }

  addCameraShake(amount: number): void {
    this.cameraRig.addCameraShake(amount);
  }

  applySuppressionPulse(intensity: number): void {
    this.suppressionLevel = Math.min(1, this.suppressionLevel + intensity);
    this.cameraRig.addSuppressionTrauma(intensity);
  }

  resetAcousticState(): void {
    this.lastSoundEmitTime = -10;
    this.lastSoundEmitRadius = 0;
  }

  emitAcousticEvent(radiusMeters: number, nowSec: number): void {
    this.lastSoundEmitRadius = Math.max(this.lastSoundEmitRadius, radiusMeters);
    this.lastSoundEmitTime = nowSec;
  }

  getActiveAcousticRadius(nowSec: number): number {
    const elapsed = nowSec - this.lastSoundEmitTime;
    if (elapsed >= 0 && elapsed <= 0.35) {
      return this.lastSoundEmitRadius;
    }
    this.lastSoundEmitRadius = 0;
    if (this.isSprinting || this.isSliding) return 18;
    if (this.currentSpeed > 1.5 && !this.isCrouching) return 7.5;
    return 0;
  }

  computeRelativeThreatAngle(sourceX: number, sourceZ: number): number {
    const dx = sourceX - this.position.x;
    const dz = sourceZ - this.position.z;
    const forwardProj = dx * -Math.sin(this.yaw) + dz * -Math.cos(this.yaw);
    const rightProj = dx * Math.cos(this.yaw) + dz * -Math.sin(this.yaw);
    return Math.atan2(rightProj, forwardProj);
  }

  applyValidatedShotDamage(
    shotId: number,
    amount: number,
    sourceX: number,
    sourceZ: number,
    _hitZone: PlayerHitZone = 'upper_torso'
  ): number {
    if (!this.alive || amount <= 0) return 0;
    if (this.spawnProtectionRemainingSec > 0) {
      this.lastArmorAbsorbed = 0;
      this.lastHealthLost = 0;
      return 0;
    }
    if (shotId > 0 && shotId === this.lastShotIdApplied) {
      return 0;
    }
    if (shotId > 0) {
      this.lastShotIdApplied = shotId;
    }
    const beforeHp = this.health + this.armor;
    this.applyDamage(amount, sourceX, sourceZ);
    const afterHp = this.health + this.armor;
    return Math.max(0, beforeHp - afterHp);
  }

  applyValidatedExplosionDamage(
    explosionId: number,
    amount: number,
    sourceX: number,
    sourceZ: number
  ): number {
    if (!this.alive || amount <= 0) return 0;
    if (this.spawnProtectionRemainingSec > 0) {
      this.lastArmorAbsorbed = 0;
      this.lastHealthLost = 0;
      return 0;
    }
    if (this.appliedExplosionIds.has(explosionId)) return 0;
    this.appliedExplosionIds.add(explosionId);
    if (this.appliedExplosionIds.size > 200) {
      const first = this.appliedExplosionIds.values().next().value;
      if (first !== undefined) this.appliedExplosionIds.delete(first);
    }
    const beforeHp = this.health + this.armor;
    this.applyDamage(amount, sourceX, sourceZ);
    const afterHp = this.health + this.armor;
    return Math.max(0, beforeHp - afterHp);
  }

  getLastDamageBreakdown(): { armorAbsorbed: number; healthLost: number } {
    return { armorAbsorbed: this.lastArmorAbsorbed, healthLost: this.lastHealthLost };
  }

  applyDamage(
    amount: number,
    sourceX: number,
    sourceZ: number,
    bypassSpawnProtection = false
  ): void {
    if (!this.alive || amount <= 0) return;
    if (this.spawnProtectionRemainingSec > 0 && !bypassSpawnProtection) {
      this.lastArmorAbsorbed = 0;
      this.lastHealthLost = 0;
      return;
    }
    amount = amount * this.incomingDamageScale;
    const relAngle = this.computeRelativeThreatAngle(sourceX, sourceZ);

    if (this.occupiedVehicleDamageHandler) {
      const shieldHandler = this.occupiedVehicleDamageHandler;
      const hullOutcome = shieldHandler(amount);
      if (!hullOutcome.hullDestroyed) {
        this.lastArmorAbsorbed = 0;
        this.lastHealthLost = 0;
        this.addCameraShake(Math.min(0.28, amount * 0.008));
        this.onDamageArc?.(relAngle, Math.min(0.65, amount / 40));
        return;
      }
      amount = hullOutcome.residualPlayerDamage;
      if (amount <= 0) {
        this.lastArmorAbsorbed = 0;
        this.lastHealthLost = 0;
        return;
      }
    }

    this.applyVitalsDamage(amount, relAngle);
  }

  /**
   * Environmental/status damage (radiation, hazard zones) that must reach the
   * operator even when the occupied vehicle hull would otherwise absorb it.
   */
  applyDirectStatusDamage(amount: number, sourceX: number, sourceZ: number): void {
    if (!this.alive || amount <= 0) return;
    if (this.spawnProtectionRemainingSec > 0) {
      this.lastArmorAbsorbed = 0;
      this.lastHealthLost = 0;
      return;
    }
    this.applyVitalsDamage(amount, this.computeRelativeThreatAngle(sourceX, sourceZ));
  }

  private applyVitalsDamage(amount: number, relAngle: number): void {
    this.timeSinceDamage = 0;
    this.isRegenerating = false;
    this.cameraRig.damageFlash = 1;
    this.addCameraShake(Math.min(0.6, amount * 0.015));

    let remaining = amount;
    let absorbed = 0;
    if (this.armor > 0) {
      absorbed = Math.min(this.armor, amount * this.armorAbsorption);
      this.armor = Math.max(0, this.armor - absorbed);
      remaining -= absorbed;
    }
    const beforeHealth = this.health;
    this.health = Math.max(0, this.health - remaining);
    this.lastArmorAbsorbed = Number(absorbed.toFixed(2));
    this.lastHealthLost = Number((beforeHealth - this.health).toFixed(2));

    this.onDamageArc?.(relAngle, Math.min(1, amount / 25));

    if (this.health <= 0) {
      this.alive = false;
      this.isRegenerating = false;
      this.motor.cancelVault(null);
      this.motor.dismountLadder(false);
      // A latched sprint/crouch captured before death must not resume on respawn.
      this.motor.clearInputLatches();
    }
  }

  getStanceHitboxes(): PlayerHitboxVolumes {
    const px = this.position.x;
    const py = this.position.y;
    const pz = this.position.z;

    if (this.motor.isSliding) {
      this._hitboxVolumes.stance = 'sliding';
      this._hitboxVolumes.totalHeight = 0.95;
      this._hitboxVolumes.headCenter.set(px, py + 0.78, pz);
      this._hitboxVolumes.headRadius = 0.19;
      this._hitboxVolumes.upperTorsoMin.set(px - 0.23, py + 0.42, pz - 0.23);
      this._hitboxVolumes.upperTorsoMax.set(px + 0.23, py + 0.68, pz + 0.23);
      this._hitboxVolumes.lowerBodyMin.set(px - 0.24, py + 0.02, pz - 0.24);
      this._hitboxVolumes.lowerBodyMax.set(px + 0.24, py + 0.42, pz + 0.24);
    } else if (this.motor.isCrouching || this.motor.isVaulting || this.motor.crouchBlend > 0.5) {
      this._hitboxVolumes.stance = 'crouching';
      this._hitboxVolumes.totalHeight = 1.15;
      this._hitboxVolumes.headCenter.set(px, py + 0.98, pz);
      this._hitboxVolumes.headRadius = 0.2;
      this._hitboxVolumes.upperTorsoMin.set(px - 0.23, py + 0.54, pz - 0.23);
      this._hitboxVolumes.upperTorsoMax.set(px + 0.23, py + 0.86, pz + 0.23);
      this._hitboxVolumes.lowerBodyMin.set(px - 0.22, py + 0.02, pz - 0.22);
      this._hitboxVolumes.lowerBodyMax.set(px + 0.22, py + 0.54, pz + 0.22);
    } else {
      this._hitboxVolumes.stance = 'standing';
      this._hitboxVolumes.totalHeight = this.standingHeight;
      this._hitboxVolumes.headCenter.set(px, py + 1.58, pz);
      this._hitboxVolumes.headRadius = 0.21;
      this._hitboxVolumes.upperTorsoMin.set(px - 0.23, py + 0.90, pz - 0.23);
      this._hitboxVolumes.upperTorsoMax.set(px + 0.23, py + 1.42, pz + 0.23);
      this._hitboxVolumes.lowerBodyMin.set(px - 0.21, py + 0.02, pz - 0.21);
      this._hitboxVolumes.lowerBodyMax.set(px + 0.21, py + 0.90, pz + 0.21);
    }

    return this._hitboxVolumes;
  }

  getVisibilitySamplePoints(): PlayerVisibilitySamplePoints {
    const hb = this.getStanceHitboxes();
    const px = this.position.x;
    const pz = this.position.z;
    const chestY = (hb.upperTorsoMin.y + hb.upperTorsoMax.y) * 0.5;
    const pelvisY = (hb.lowerBodyMin.y + hb.lowerBodyMax.y) * 0.5;

    const rightX = Math.cos(this.yaw) * 0.24;
    const rightZ = -Math.sin(this.yaw) * 0.24;

    this._samplePoints.head.copy(hb.headCenter);
    this._samplePoints.chest.set(px, chestY, pz);
    this._samplePoints.pelvis.set(px, pelvisY, pz);
    this._samplePoints.leftShoulder.set(px - rightX, chestY + 0.08, pz - rightZ);
    this._samplePoints.rightShoulder.set(px + rightX, chestY + 0.08, pz + rightZ);

    return this._samplePoints;
  }

  heal(amount: number): number {
    if (!this.alive || amount <= 0) return 0;
    const before = this.health;
    this.health = Math.min(this.maxHealth, this.health + amount);
    return Number((this.health - before).toFixed(2));
  }

  resupply(): { healthRestored: number; armorRestored: number } {
    const beforeHp = this.health;
    const beforeArmor = this.armor;
    this.health = Math.min(this.maxHealth, this.health + Math.round(this.maxHealth * 0.45));
    this.armor = Math.min(this.maxArmor, this.armor + Math.round(this.maxArmor * 0.55));
    this.grenades = Math.min(4, this.grenades + 2);
    return {
      healthRestored: Number((this.health - beforeHp).toFixed(2)),
      armorRestored: Number((this.armor - beforeArmor).toFixed(2)),
    };
  }

  public reset(): void {
    this.resetAcousticState();
    this.motor.reset();
    this.cameraRig.reset();
    // The camera spring/shake stream is per-mission like every other simulation stream: the camera
    // pose it jitters feeds the aim ray, so inheriting the previous mission's draw position made the
    // first shots of the next mission (or of a restarted attempt) land elsewhere.
    this.rng.resetToInitialSeed();
    // Same rationale as spawn(): a rebuilt world restarts the telemetry sequence at 0.
    this.appliedExplosionIds.clear();
    this.lastShotIdApplied = -1;
    this.timeSinceDamage = 10;
  }

  snapInterpolation(): void {
    this.motor.snapInterpolation();
  }

  applyLookInput(input: InputQueryPort, isAds: boolean, dt = 1 / 60): void {
    if (!this.alive) return;
    const res = this.cameraRig.applyLookInput(
      input,
      isAds,
      this.touchAimFrictionScale,
      dt,
      this.yaw,
      this.pitch
    );
    this.yaw = res.yaw;
    this.pitch = res.pitch;
  }

  getLandingSpringOffset(): number {
    return this.cameraRig.landCompressionOffset;
  }

  getLastVaultProbe(): Readonly<VaultProbeResult> {
    return this.motor._vaultProbeScratch;
  }

  tryMountLadder(collision: CollisionWorld): boolean {
    if (!this.alive) return false;
    return this.motor.tryMountLadder(collision, this.yaw, () => {
      this.audio.play2D('footstep', 2, 0.3);
    });
  }

  dismountLadder(jumpOff: boolean): void {
    this.motor.dismountLadder(jumpOff);
  }

  update(
    dt: number,
    input: InputQueryPort,
    collision: CollisionWorld,
    isAds: boolean,
    weaponMobilityFactor: number,
    headBobIntensity: number,
    inVehicle: boolean
  ): void {
    if (!this.alive) return;
    this.cameraRig.activeHeadBobIntensity = Math.max(
      0,
      Math.min(1.5, Number.isFinite(headBobIntensity) ? headBobIntensity : 1.0)
    );

    this.timeSinceDamage += dt;
    this.spawnProtectionRemainingSec = Math.max(0, this.spawnProtectionRemainingSec - dt);
    this.suppressionLevel = Math.max(0, this.suppressionLevel - dt * 0.85);

    if (this.timeSinceDamage >= this.hpRegenDelaySec && this.health < this.hpRegenCap) {
      const beforeRegen = this.health;
      this.health = Math.min(this.hpRegenCap, this.health + this.hpRegenRatePerSec * dt);
      const regenDelta = this.health - beforeRegen;
      this.isRegenerating = regenDelta > 0;
      if (regenDelta > 0) {
        this.onHealthRegenerated?.(regenDelta);
      }
    } else {
      this.isRegenerating = false;
    }

    this.applyLookInput(input, isAds, dt);
    this.cameraRig.tickSpringsAndShake(dt, this.rng);

    this.motor.update(
      dt,
      input,
      collision,
      isAds,
      weaponMobilityFactor,
      this.yaw,
      this.pitch,
      inVehicle,
      (impactVy) => this.cameraRig.triggerLandingSpring(impactVy),
      (vol) => this.audio.play2D('footstep', 2, vol),
      (stepDy) => {
        this.cameraRig.eyeStepOffset = THREE.MathUtils.clamp(
          this.cameraRig.eyeStepOffset - stepDy,
          -0.52,
          0.15
        );
      }
    );

    if (this.motor.grounded && this.motor.currentSpeed > 1.2 && !this.motor.isSliding) {
      this.cameraRig.bobTime += dt * (this.motor.isSprinting ? 13 : 8.8);
      this.motor.stepDistAccum += this.motor.currentSpeed * dt;
      if (this.motor.stepDistAccum >= (this.motor.isSprinting ? 2.6 : 2.1)) {
        this.motor.stepDistAccum = 0;
        this.audio.play2D('footstep', 2, 0.25);
      }
    }
  }

  syncCamera(
    camera: THREE.PerspectiveCamera,
    baseFov: number,
    adsFov: number,
    isAds: boolean,
    dt: number,
    alpha = 1
  ): void {
    this.cameraRig.syncCamera(
      camera,
      this.position,
      this.prevPosition,
      this.yaw,
      this.pitch,
      baseFov,
      adsFov,
      isAds,
      dt,
      alpha,
      this.motor.isSliding,
      this.motor.crouchBlend,
      this.motor.isVaulting,
      this.motor.isSprinting,
      this.motor.currentSpeed,
      this.motor.grounded,
      this.motor.lastMoveResult,
      this.motor.vaultRollOffset,
      this.motor.vaultPitchOffset
    );
  }

  getEyePosition(out: THREE.Vector3): THREE.Vector3 {
    return this.cameraRig.getEyePosition(
      this.position,
      this.motor.isSliding,
      this.motor.crouchBlend,
      out
    );
  }

  getDamageFlash(): number {
    return this.cameraRig.damageFlash;
  }

  getMovementTelemetry(
    weaponName: string,
    equipTimerSec: number,
    reloadStage: PlayerMovementTelemetry['reloadStage'],
    reloadProgress: number
  ): PlayerMovementTelemetry {
    const speed3d = this.velocity.length();
    return {
      speed: Number(speed3d.toFixed(2)),
      horizontalSpeed: Number(this.currentSpeed.toFixed(2)),
      velX: Number(this.velocity.x.toFixed(2)),
      velY: Number(this.velocity.y.toFixed(2)),
      velZ: Number(this.velocity.z.toFixed(2)),
      stance: this.motor.isVaulting
        ? 'vaulting'
        : this.motor.isSliding
          ? 'sliding'
          : this.motor.isCrouching
            ? 'crouching'
            : 'standing',
      grounded: this.motor.grounded,
      airTimeSec: Number(this.motor.airTimeSec.toFixed(2)),
      lastJumpImpulse: this.motor.lastJumpImpulse,
      lastLandImpulse: this.motor.lastLandImpulse,
      accelState: this.motor.accelState,
      recoilPitchDeg: Number(((this.cameraRig.recoilPitchOffset * 180) / Math.PI).toFixed(2)),
      recoilYawDeg: Number(((this.cameraRig.recoilYawOffset * 180) / Math.PI).toFixed(2)),
      suppressionLevel: Number(this.suppressionLevel.toFixed(2)),
      trauma: Number(this.cameraRig.trauma.toFixed(2)),
      weaponName,
      equipTimerSec: Number(equipTimerSec.toFixed(2)),
      reloadStage,
      reloadProgress: Number(reloadProgress.toFixed(2)),
    };
  }

  getPhysicsInspectorRow(): PhysicsBodyInspectorRow {
    const stanceH = this.motor.isVaulting
      ? VAULT_CAPSULE_HEIGHT
      : this.motor.isSliding
        ? 0.95
        : this.motor.isCrouching
          ? this.motor.crouchedHeight
          : this.motor.standingHeight;
    const physicalState = this.motor.isClimbingLadder
      ? 'CLIMBING'
      : this.motor.isVaulting
        ? 'VAULTING'
        : !this.motor.grounded
          ? 'AIRBORNE'
          : this.motor.isSliding
            ? 'SLIDING'
            : this.motor.isCrouching
              ? 'CROUCHED'
              : 'GROUNDED';

    const nx = this.motor.lastMoveResult?.hitWall
      ? this.motor.lastMoveResult.wallNormalX
      : (this.motor.lastMoveResult?.groundNormalX ?? 0);
    const ny = this.motor.lastMoveResult?.hitWall
      ? this.motor.lastMoveResult.wallNormalY
      : (this.motor.lastMoveResult?.groundNormalY ?? 1);
    const nz = this.motor.lastMoveResult?.hitWall
      ? this.motor.lastMoveResult.wallNormalZ
      : (this.motor.lastMoveResult?.groundNormalZ ?? 0);

    return {
      id: 'player',
      entityType: 'player',
      classification: 'character',
      shape: 'capsule',
      dimensions: `r=${this.motor.capsuleRadius}m h=${stanceH}m`,
      x: Number(this.position.x.toFixed(2)),
      y: Number(this.position.y.toFixed(2)),
      z: Number(this.position.z.toFixed(2)),
      yaw: Number(this.yaw.toFixed(2)),
      vx: Number(this.velocity.x.toFixed(2)),
      vy: Number(this.velocity.y.toFixed(2)),
      vz: Number(this.velocity.z.toFixed(2)),
      ax: 0,
      ay: this.motor.isClimbingLadder ? 0 : -21.5,
      az: 0,
      speed: Number(this.currentSpeed.toFixed(2)),
      massKg: 85,
      layer: COLLISION_LAYER.PLAYER,
      layerLabel: formatCollisionLayer(COLLISION_LAYER.PLAYER),
      mask: PHYSICS_MASKS.CHARACTER_SOLID,
      maskLabel: formatCollisionLayer(PHYSICS_MASKS.CHARACTER_SOLID),
      physicalState,
      lastCollisionId: this.motor.lastMoveResult?.lastBlockerId ?? this.motor.activeLadder?.id ?? null,
      lastNormalX: Number(nx.toFixed(2)),
      lastNormalY: Number(ny.toFixed(2)),
      lastNormalZ: Number(nz.toFixed(2)),
      contactCount: this.motor.lastMoveResult?.activeContacts ?? (this.motor.grounded ? 1 : 0),
    };
  }
}
