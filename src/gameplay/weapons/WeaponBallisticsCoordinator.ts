import * as THREE from 'three';
import { intersectRayBox, intersectRaySphere } from '@/src/physics/broadphase/rayMath';
import { AudioManager } from '@/src/audio/AudioManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { LockOnState } from '@/src/schemas/events.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';
import {
  computeCameraMotionScale,
  WEAPON_RECOIL_SIGNATURES,
} from '@/src/gameplay/combat/CombatFeedbackDirector';
import { MotionScaleSettings } from '@/src/gameplay/contracts/GameplayPorts';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { HomingTarget, ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { WEAPON_ANIM_PROFILES } from './WeaponAnimProfiles';
import { computeWeaponSpreadRad } from './WeaponRecoilAndSpread';
import { computeRangeFalloffMultiplier } from './WeaponBallistics';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import { ResolvedWeaponProfile } from '@/src/campaign/AttachmentCompositionEngine';

export type EnemyHitboxZone = 'head' | 'upper_torso' | 'lower_body';

export interface HitscanTarget {
  id: string;
  kind: 'enemy' | 'air' | 'vehicle';
  name: string;
  alive: boolean;
  position: THREE.Vector3;
  hitRadius: number;
  headPosition?: THREE.Vector3;
  headRadius?: number;
  lowerBodyPosition?: THREE.Vector3;
  lowerBodyRadius?: number;
  torsoBoxMin?: THREE.Vector3;
  torsoBoxMax?: THREE.Vector3;
  lowerBodyBoxMin?: THREE.Vector3;
  lowerBodyBoxMax?: THREE.Vector3;
  onHit: (
    damage: number,
    isHeadshot: boolean,
    hitPoint: THREE.Vector3,
    hitZone?: EnemyHitboxZone,
    armorPenetration?: number,
    hitDir?: THREE.Vector3,
    impulseWeight?: number
  ) => void;
}

export interface WeaponCombatVfxHooks {
  onMuzzleFired?: (
    weaponId: WeaponId,
    muzzlePos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    rightDir: THREE.Vector3,
    isHeavyOrdnance: boolean
  ) => void;
  onWorldImpact?: (
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    impactPos: THREE.Vector3,
    impactNormal: THREE.Vector3,
    distanceMeters: number,
    colliderId?: string
  ) => void;
}

export interface FireShotContext {
  config: ResolvedWeaponProfile;
  player: PlayerController;
  camera: THREE.PerspectiveCamera;
  collision: CollisionWorld;
  hitscanTargets: HitscanTarget[];
  isAds: boolean;
  lockStatus: LockOnState['status'];
  lockTarget: (HomingTarget & { label: string }) | null;
  headshotDamageScale: number;
  bodyDamageScale: number;
  accumulatedSimTime: number;
  motionSettings: MotionScaleSettings;
  recoilRollSign: number;
  combatVfxHooks?: WeaponCombatVfxHooks;
  onDestructibleHit: (colliderId: string, damage: number) => void;
}

export interface FireShotResult {
  shotsHit: number;
  recoilKickZDelta: number;
  recoilKickPitchDelta: number;
  recoilKickRoll: number;
  nextRecoilRollSign: number;
  hitZoneCounts: {
    head: number;
    upper_torso: number;
    lower_body: number;
  };
}

export class WeaponBallisticsCoordinator {
  private readonly _rayDir = new THREE.Vector3();
  private readonly _shotDir = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _endPoint = new THREE.Vector3();
  private readonly _impactNormal = new THREE.Vector3();
  private readonly _muzzleWorld = new THREE.Vector3();
  private readonly _worldHit: RayHit = {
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

  constructor(
    private readonly rng: SimulationRng,
    private readonly audio: AudioManager,
    private readonly vfx: VFXPool,
    private readonly projectiles: ProjectileManager
  ) {}

  /**
   * Returns the recoil/spread stream to its construction seed.
   *
   * `WeaponSystem` hands this coordinator a generator once, at construction, and keeps using it after
   * `WeaponSystem.update` adopts the world stream for its own recoil state — so this is a stream no
   * `SimulationWorld.resetRandomStreams()` entry reaches. Without the reset a mission inherits the
   * previous mission's draw position, which moves the first shot's yaw drift and can change what the
   * shot hits.
   */
  public resetRandomState(): void {
    this.rng.resetToInitialSeed();
  }

  public fireShot(ctx: FireShotContext): FireShotResult {
    const cfg = ctx.config;
    const animProf = WEAPON_ANIM_PROFILES[cfg.id];
    const adsRecoilMul = ctx.isAds ? 0.55 : 1.0;
    const recoilKickZDelta = (animProf?.recoilKickZ ?? 0.062) * adsRecoilMul;
    const recoilKickPitchDelta = (animProf?.recoilPitch ?? 0.085) * adsRecoilMul;
    const nextRecoilRollSign = -ctx.recoilRollSign;
    const recoilKickRoll = (animProf?.recoilRoll ?? 0.025) * adsRecoilMul * nextRecoilRollSign;

    const effectiveDamage = cfg.damage;
    const recoilScale = ctx.isAds ? 0.65 : 1.0;

    const sig = WEAPON_RECOIL_SIGNATURES[cfg.id];
    const motionScale = computeCameraMotionScale(ctx.motionSettings);
    const yawKick =
      (sig.horizontalDriftBias + (this.rng.next() - 0.5) * 1.65) * cfg.recoilYaw * recoilScale;

    ctx.player.addRecoilKick(cfg.recoilPitch * recoilScale, yawKick, sig, ctx.isAds, motionScale);
    ctx.player.emitAcousticEvent(cfg.soundRadiusMeters, ctx.accumulatedSimTime);
    this.audio.playWeaponSound(cfg.id, undefined, cfg.isSuppressed);

    ctx.camera.getWorldDirection(this._rayDir);
    this._right.set(1, 0, 0).applyQuaternion(ctx.camera.quaternion);
    this._up.set(0, 1, 0).applyQuaternion(ctx.camera.quaternion);
    this._rayOrigin.copy(ctx.camera.position);

    // Muzzle world position for tracers/shells
    const muzzleWorld = this._muzzleWorld
      .copy(this._rayOrigin)
      .addScaledVector(this._rayDir, 0.85)
      .addScaledVector(this._right, ctx.isAds ? 0 : 0.18)
      .addScaledVector(this._up, -0.14);

    this.vfx.spawnMuzzleLight(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z);
    if (ctx.combatVfxHooks?.onMuzzleFired) {
      ctx.combatVfxHooks.onMuzzleFired(
        cfg.id,
        muzzleWorld,
        this._rayDir,
        this._right,
        cfg.category === 'launcher'
      );
    }

    if (cfg.projectileType !== 'hitscan') {
      const homing =
        cfg.projectileType === 'guided_missile' && ctx.lockStatus === 'locked' && ctx.lockTarget
          ? ctx.lockTarget
          : null;
      this.projectiles.spawn({
        kind: cfg.projectileType,
        fromPlayer: true,
        origin: muzzleWorld,
        direction: this._rayDir,
        speed: cfg.muzzleVelocity,
        damage: effectiveDamage,
        blastRadius: cfg.blastRadius,
        homingTarget: homing,
      });
      return {
        shotsHit: 0,
        recoilKickZDelta,
        recoilKickPitchDelta,
        recoilKickRoll,
        nextRecoilRollSign,
        hitZoneCounts: { head: 0, upper_torso: 0, lower_body: 0 },
      };
    }

    let shotsHit = 0;
    const hitZoneCounts = { head: 0, upper_torso: 0, lower_body: 0 };
    const spread = computeWeaponSpreadRad(cfg, ctx.isAds, ctx.player.isCrouching, ctx.player.currentSpeed);

    for (let p = 0; p < cfg.pelletCount; p++) {
      const sx = (this.rng.next() - 0.5) * 2 * spread;
      const sy = (this.rng.next() - 0.5) * 2 * spread;
      const dir = this._shotDir
        .copy(this._rayDir)
        .addScaledVector(this._right, sx)
        .addScaledVector(this._up, sy)
        .normalize();

      const worldHit = ctx.collision.sweptSegmentTest(
        this._rayOrigin.x,
        this._rayOrigin.y,
        this._rayOrigin.z,
        dir.x,
        dir.y,
        dir.z,
        cfg.rangeMeters,
        COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER | COLLISION_LAYER.DESTRUCTIBLE,
        this._worldHit
      );

      let bestDist = worldHit ? this._worldHit.distance : cfg.rangeMeters;
      let hitTarget: HitscanTarget | null = null;
      let hitHead = false;
      let hitZone: EnemyHitboxZone = 'upper_torso';

      // Test ray against enemy 3-zone anatomical volumes (head -> upper_torso -> lower_body) & air/vehicle spheres
      for (let i = 0; i < ctx.hitscanTargets.length; i++) {
        const t = ctx.hitscanTargets[i];
        if (!t.alive) continue;

        if (t.headPosition && t.headRadius) {
          const dHead = intersectRaySphere(this._rayOrigin, dir, t.headPosition, t.headRadius, bestDist);
          if (dHead !== null && dHead < bestDist) {
            bestDist = dHead;
            hitTarget = t;
            hitHead = true;
            hitZone = 'head';
            continue;
          }
        }

        let dTorso: number | null = null;
        if (t.torsoBoxMin && t.torsoBoxMax) {
          dTorso = intersectRayBox(this._rayOrigin, dir, t.torsoBoxMin, t.torsoBoxMax, bestDist);
        }
        const dBodySphere = intersectRaySphere(this._rayOrigin, dir, t.position, t.hitRadius, bestDist);
        if (dBodySphere !== null && (dTorso === null || dBodySphere < dTorso)) {
          dTorso = dBodySphere;
        }
        if (dTorso !== null && dTorso < bestDist) {
          bestDist = dTorso;
          hitTarget = t;
          hitHead = false;
          hitZone = 'upper_torso';
          continue;
        }

        let dLower: number | null = null;
        if (t.lowerBodyBoxMin && t.lowerBodyBoxMax) {
          dLower = intersectRayBox(this._rayOrigin, dir, t.lowerBodyBoxMin, t.lowerBodyBoxMax, bestDist);
        }
        if (t.lowerBodyPosition && t.lowerBodyRadius) {
          const dLowerSphere = intersectRaySphere(
            this._rayOrigin,
            dir,
            t.lowerBodyPosition,
            t.lowerBodyRadius,
            bestDist
          );
          if (dLowerSphere !== null && (dLower === null || dLowerSphere < dLower)) {
            dLower = dLowerSphere;
          }
        }
        if (dLower !== null && dLower < bestDist) {
          bestDist = dLower;
          hitTarget = t;
          hitHead = false;
          hitZone = 'lower_body';
        }
      }

      const endPoint = this._endPoint.copy(this._rayOrigin).addScaledVector(dir, bestDist);
      if (p === 0 || p % 3 === 0) {
        this.vfx.spawnTracer(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, endPoint.x, endPoint.y, endPoint.z);
      }

      const falloffMult = computeRangeFalloffMultiplier(cfg.category, bestDist, cfg.rangeMeters);

      if (hitTarget) {
        shotsHit++;
        if (hitTarget.kind === 'enemy') {
          hitZoneCounts[hitZone]++;
        }
        const zoneMult = hitHead
          ? cfg.headshotMultiplier * ctx.headshotDamageScale
          : (hitZone === 'lower_body' ? 0.85 : 1.0) * ctx.bodyDamageScale;
        const finalDmg = effectiveDamage * falloffMult * zoneMult;
        hitTarget.onHit(
          finalDmg,
          hitHead,
          endPoint,
          hitZone,
          cfg.armorPenetration,
          dir,
          sig.hitImpulseWeight
        );
        if (hitTarget.kind !== 'enemy') {
          this.vfx.spawnImpact(endPoint.x, endPoint.y, endPoint.z, 'metal');
        }
      } else if (worldHit) {
        if (this._worldHit.collider && (this._worldHit.collider.layer & COLLISION_LAYER.DESTRUCTIBLE) !== 0) {
          shotsHit++;
          ctx.onDestructibleHit(this._worldHit.collider.id, effectiveDamage * falloffMult);
        }
        if (!ctx.combatVfxHooks?.onWorldImpact) {
          this.vfx.spawnImpact(endPoint.x, endPoint.y, endPoint.z, 'concrete');
        }
        if (p === 0 || p % 3 === 0) {
          this._impactNormal.set(
            this._worldHit.normalX,
            this._worldHit.normalY,
            this._worldHit.normalZ
          );
          if (this._impactNormal.lengthSq() < 0.001) {
            this._impactNormal.copy(dir).negate();
          }
          ctx.combatVfxHooks?.onWorldImpact?.(
            this._rayOrigin,
            dir,
            endPoint,
            this._impactNormal,
            bestDist,
            this._worldHit.collider?.id
          );
        }
      }
    }

    return {
      shotsHit,
      recoilKickZDelta,
      recoilKickPitchDelta,
      recoilKickRoll,
      nextRecoilRollSign,
      hitZoneCounts,
    };
  }
}
