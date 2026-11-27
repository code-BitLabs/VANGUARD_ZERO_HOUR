import * as THREE from 'three';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { FirstPersonAnimationGraph } from '@/src/gameplay/player/FirstPersonAnimationGraph';
import type { IWeaponViewPresenter, WeaponReloadStage } from '@/src/gameplay/contracts/WeaponViewContracts';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { ResolvedWeaponProfile } from '@/src/campaign/AttachmentCompositionEngine';
import {
  WEAPON_ANIM_PROFILES,
  WEAPON_SOCKET_OFFSETS,
} from './WeaponAnimProfiles';

export interface ViewModelTransformContext {
  dt: number;
  activeWeaponId: WeaponId;
  config: ResolvedWeaponProfile;
  player: PlayerController;
  inVehicle: boolean;
  /** Authoritative presence decision from WeaponSystem; never re-derived here. */
  viewModelVisible: boolean;
  isAds: boolean;
  isScoped: boolean;
  isReloading: boolean;
  reloadStage: WeaponReloadStage;
  reloadProgress: number;
  equipTimer: number;
  muzzleFlashTimer: number;
  recoilKickZ: number;
  recoilKickPitch: number;
  recoilKickRoll: number;
  shotAnimAge: number;
  viewPresenter?: IWeaponViewPresenter;
  rocketLauncherAmmoInMag?: number;
}

export class WeaponViewModelAnimator {
  public readonly animGraph = new FirstPersonAnimationGraph();
  private readonly _scratchRightGrip = new THREE.Vector3();
  private readonly _scratchLeftForegrip = new THREE.Vector3();
  private readonly _scratchMagazine = new THREE.Vector3();
  private readonly _scratchChargingHandle = new THREE.Vector3();

  public adsBlend = 0;
  public sprintBlend = 0;
  public slideBlend = 0;
  public vaultBlend = 0;
  public reloadBlend = 0;
  public equipDropOffset = 0;
  public strafeRoll = 0;
  public drumAngle = 0;
  public drumTargetAngle = 0;

  public swayX = 0;
  public swayY = 0;
  public curPosZ = -0.44;
  public animTime = 0;
  public stridePhase = 0;

  public reset(): void {
    this.adsBlend = 0;
    this.sprintBlend = 0;
    this.slideBlend = 0;
    this.vaultBlend = 0;
    this.reloadBlend = 0;
    this.equipDropOffset = 0;
    this.strafeRoll = 0;
    this.drumAngle = 0;
    this.drumTargetAngle = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.curPosZ = -0.44;
    this.animTime = 0;
    this.stridePhase = 0;
  }

  private smooth01(t: number): number {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
  }

  public update(ctx: ViewModelTransformContext): void {
    const prof = WEAPON_ANIM_PROFILES[ctx.activeWeaponId];
    const sockets = WEAPON_SOCKET_OFFSETS[ctx.activeWeaponId];
    if (!prof || !sockets) return;

    const dt = ctx.dt;
    const player = ctx.player;
    const cfg = ctx.config;

    this.animTime += dt;
    if (player.grounded && player.currentSpeed > 0.6 && !player.isSliding && !player.isVaulting) {
      this.stridePhase +=
        dt *
        (player.isSprinting ? 12.8 : 8.4) *
        Math.min(1.3, Math.max(0.45, player.currentSpeed / 6.2));
    }

    // Muzzle flash mesh & dynamic viewmodel PointLight
    const flashActive = ctx.muzzleFlashTimer > 0 && !ctx.isScoped;

    // Frame-rate independent damped state blends
    const dampAds = 1 - Math.exp(-prof.adsSpeed * dt);
    const dampPose = 1 - Math.exp(-14 * dt);
    this.adsBlend = THREE.MathUtils.lerp(
      this.adsBlend,
      ctx.isAds && !ctx.isReloading && !player.isVaulting ? 1 : 0,
      dampAds
    );
    this.sprintBlend = THREE.MathUtils.lerp(
      this.sprintBlend,
      player.isSprinting && !ctx.isReloading && !player.isVaulting ? 1 : 0,
      dampPose
    );
    this.slideBlend = THREE.MathUtils.lerp(
      this.slideBlend,
      player.isSliding && !player.isVaulting ? 1 : 0,
      dampPose
    );
    this.vaultBlend = THREE.MathUtils.lerp(
      this.vaultBlend,
      player.isVaulting ? 1 : 0,
      dampPose
    );
    this.reloadBlend = THREE.MathUtils.lerp(
      this.reloadBlend,
      ctx.isReloading ? 1 : 0,
      dampPose
    );

    const equipTarget =
      cfg.equipTimeSec > 0 ? Math.min(1, ctx.equipTimer / cfg.equipTimeSec) : 0;
    this.equipDropOffset = THREE.MathUtils.lerp(
      this.equipDropOffset,
      equipTarget,
      1 - Math.exp(-20 * dt)
    );

    // Lateral strafe roll (zero allocation: derive right vector from player.yaw)
    const rightX = Math.cos(player.yaw);
    const rightZ = -Math.sin(player.yaw);
    const latSpeed = player.velocity.x * rightX + player.velocity.z * rightZ;
    const targetStrafeRoll = THREE.MathUtils.clamp(
      -latSpeed * 0.0085 * (1 - this.adsBlend * 0.75),
      -0.08,
      0.08
    );
    this.strafeRoll = THREE.MathUtils.lerp(
      this.strafeRoll,
      targetStrafeRoll,
      1 - Math.exp(-12 * dt)
    );

    // Multi-stage reload choreography synced purely to authoritative WeaponSystem reload state
    const reloadStage = ctx.reloadStage;
    const reloadProg = ctx.reloadProgress;
    let rPosX = 0;
    let rPosY = 0;
    let rPosZ = 0;
    let rRotX = 0;
    let rRotY = 0;
    let rRotZ = 0;
    let boltChamberTravel = 0;

    if (ctx.isReloading) {
      if (reloadStage === 'MAG_OUT') {
        const u = this.smooth01(reloadProg / 0.35);
        rPosX = -0.045 * u;
        rPosY = -0.035 * u;
        rPosZ = -0.02 * u;
        rRotX = -0.18 * u;
        rRotY = 0.36 * u;
        rRotZ = 0.42 * u;
      } else if (reloadStage === 'MAG_IN') {
        const u = this.smooth01((reloadProg - 0.35) / 0.43);
        const invU = 1 - u;
        const lockPulse = u > 0.82 ? Math.sin(((u - 0.82) / 0.18) * Math.PI) : 0;
        rPosX = -0.045 * (0.4 + 0.6 * invU);
        rPosY = -0.035 * (0.35 + 0.65 * invU) + lockPulse * 0.024;
        rPosZ = -0.02 * invU;
        rRotX = -0.18 * (0.3 + 0.7 * invU) + lockPulse * 0.04;
        rRotY = 0.36 * (0.3 + 0.7 * invU);
        rRotZ = 0.42 * (0.4 + 0.6 * invU);
        if (prof.reloadStyle === 'rotary_drum') {
          this.drumAngle += dt * 7.5;
          this.drumTargetAngle = this.drumAngle;
        }
      } else {
        // CHAMBER stage (0.78..1.0)
        const u = this.smooth01((reloadProg - 0.78) / 0.22);
        const invU = 1 - u;
        const pullBell = Math.sin(u * Math.PI);
        rPosX = -0.02 * invU;
        rPosY = -0.015 * invU + pullBell * 0.014;
        rRotX = -0.06 * invU + pullBell * 0.06;
        rRotY = 0.12 * invU;
        rRotZ = 0.16 * invU + pullBell * 0.08;
        boltChamberTravel = pullBell * 0.068;
      }
    }

    // Bolt / Slide / Pump / Warhead / Rotary Drum actuation offset
    let slideOffsetZ = 0;
    let slideOrBoltRotationZ = 0;
    let slideOrBoltVisible = true;
    if (ctx.activeWeaponId === 'rocket_launcher') {
      const warheadLoaded = (ctx.rocketLauncherAmmoInMag ?? 0) > 0 || (ctx.isReloading && reloadStage !== 'MAG_OUT');
      slideOrBoltVisible = warheadLoaded;
      let warheadOffsetZ = ctx.recoilKickZ * 0.55;
      if (ctx.isReloading && reloadStage === 'MAG_IN') {
        const insertU = this.smooth01((reloadProg - 0.35) / 0.43);
        warheadOffsetZ = -0.26 * (1 - insertU);
      }
      slideOffsetZ = warheadOffsetZ;
    } else if (ctx.activeWeaponId === 'grenade_launcher') {
      this.drumAngle = THREE.MathUtils.lerp(
        this.drumAngle,
        this.drumTargetAngle,
        1 - Math.exp(-20 * dt)
      );
      slideOrBoltRotationZ = this.drumAngle;
      slideOffsetZ = ctx.recoilKickZ * 0.35;
    } else {
      let actionCycleZ = 0;
      let actionBoltRoll = 0;
      if (ctx.activeWeaponId === 'sniper_rifle') {
        if (ctx.shotAnimAge > 0.14 && ctx.shotAnimAge < 0.72) {
          const p = (ctx.shotAnimAge - 0.14) / 0.58;
          const bell = Math.sin(p * Math.PI);
          actionCycleZ = bell * 0.065;
          actionBoltRoll = -0.78 * bell;
        } else if (ctx.isReloading && reloadStage === 'CHAMBER') {
          actionBoltRoll = -0.78 * Math.sin(((reloadProg - 0.78) / 0.22) * Math.PI);
        }
        slideOrBoltRotationZ = actionBoltRoll;
      } else if (ctx.activeWeaponId === 'shotgun') {
        if (ctx.shotAnimAge > 0.08 && ctx.shotAnimAge < 0.32) {
          actionCycleZ =
            Math.sin(((ctx.shotAnimAge - 0.08) / 0.24) * Math.PI) * 0.075;
        }
      }
      slideOffsetZ = ctx.recoilKickZ * 0.55 + boltChamberTravel + actionCycleZ;
    }

    // Idle breathing + movement figure-8 sway (reduced smoothly during ADS)
    const swayAtten =
      (1 - this.adsBlend * 0.84) * (1 - this.vaultBlend * 0.65) * prof.swayScale;
    const breathX = Math.cos(this.animTime * 1.45) * 0.0022 * swayAtten;
    const breathY = Math.sin(this.animTime * 2.15) * 0.0028 * swayAtten;
    const isMoving =
      player.grounded &&
      player.currentSpeed > 0.7 &&
      !player.isSliding &&
      !player.isVaulting;
    const speedNorm = isMoving ? Math.min(1.25, player.currentSpeed / 6.2) : 0;
    const bobX = Math.sin(this.stridePhase) * 0.011 * speedNorm * swayAtten;
    const bobY = Math.abs(Math.cos(this.stridePhase)) * 0.009 * speedNorm * swayAtten;

    // Vault tuck & landing spring suspension weight dip
    const landSpring = player.getLandingSpringOffset();
    const vaultOffX = -0.1 * this.vaultBlend;
    const vaultOffY = -0.14 * this.vaultBlend;
    const vaultOffZ = 0.08 * this.vaultBlend;

    // Sprint low-ready offset & slide tilt
    const sprintOffX = -0.05 * this.sprintBlend;
    const sprintOffY = -0.055 * this.sprintBlend;
    const sprintOffZ = 0.04 * this.sprintBlend;
    const slideOffY = -0.03 * this.slideBlend;

    // Equip raise drop
    const equipDropY = -0.26 * this.equipDropOffset;
    const equipPitch = -0.44 * this.equipDropOffset;
    const equipYaw = -0.16 * this.equipDropOffset;

    const baseX = THREE.MathUtils.lerp(prof.hipPos[0], prof.adsPos[0], this.adsBlend);
    const baseY = THREE.MathUtils.lerp(prof.hipPos[1], prof.adsPos[1], this.adsBlend);
    const baseZ = THREE.MathUtils.lerp(prof.hipPos[2], prof.adsPos[2], this.adsBlend);

    const targetX =
      baseX + breathX + bobX + rPosX * this.reloadBlend + sprintOffX + vaultOffX;
    const targetY =
      baseY +
      breathY +
      bobY +
      landSpring * 0.16 +
      rPosY * this.reloadBlend +
      sprintOffY +
      slideOffY +
      vaultOffY +
      equipDropY;
    const targetZ =
      baseZ +
      ctx.recoilKickZ +
      rPosZ * this.reloadBlend +
      sprintOffZ +
      vaultOffZ;

    const posAlpha = 1 - Math.exp(-18 * dt);
    this.swayX = THREE.MathUtils.lerp(this.swayX, targetX, posAlpha);
    this.swayY = THREE.MathUtils.lerp(this.swayY, targetY, posAlpha);
    this.curPosZ = THREE.MathUtils.lerp(this.curPosZ, targetZ, posAlpha);

    // Rotational hierarchy: recoil pitch + reload cant + sprint ready cant + vault tuck + strafe/slide roll
    const rotX =
      ctx.recoilKickPitch +
      landSpring * 0.22 +
      rRotX * this.reloadBlend +
      prof.sprintCantX * this.sprintBlend +
      -0.32 * this.vaultBlend +
      equipPitch;
    const rotY =
      THREE.MathUtils.lerp(prof.hipRotY, 0, this.adsBlend) +
      rRotY * this.reloadBlend +
      prof.sprintCantY * this.sprintBlend +
      0.34 * this.vaultBlend +
      equipYaw;
    const rotZ =
      ctx.recoilKickRoll +
      this.strafeRoll +
      0.16 * this.slideBlend +
      rRotZ * this.reloadBlend +
      prof.sprintCantZ * this.sprintBlend +
      0.22 * this.vaultBlend;

    // Evaluate Stage 5B TRN-19 First-Person Animation Graph
    const equipProg =
      ctx.equipTimer > 0 && cfg.equipTimeSec > 0
        ? Math.min(1, Math.max(0, 1 - ctx.equipTimer / cfg.equipTimeSec))
        : 0;

    this._scratchRightGrip.set(
      sockets.rightGrip[0],
      sockets.rightGrip[1],
      sockets.rightGrip[2]
    );
    this._scratchLeftForegrip.set(
      sockets.leftForegrip[0],
      sockets.leftForegrip[1],
      sockets.leftForegrip[2]
    );
    this._scratchMagazine.set(
      sockets.magazine[0],
      sockets.magazine[1],
      sockets.magazine[2]
    );
    this._scratchChargingHandle.set(
      sockets.chargingHandle[0],
      sockets.chargingHandle[1],
      sockets.chargingHandle[2]
    );

    this.animGraph.evaluate({
      dt,
      weaponId: ctx.activeWeaponId,
      alive: player.alive,
      inVehicle: ctx.inVehicle,
      grounded: player.grounded,
      currentSpeed: player.currentSpeed,
      isSprinting: player.isSprinting,
      isCrouching: player.isCrouching,
      isSliding: player.isSliding,
      isVaulting: player.isVaulting,
      isAds: ctx.isAds,
      isReloading: ctx.isReloading,
      reloadStage,
      reloadProgress: reloadProg,
      equipProgress01: equipProg,
      landingSpringOffset: player.getLandingSpringOffset(),
      rightGripLocal: this._scratchRightGrip,
      leftForegripLocal: this._scratchLeftForegrip,
      magazineSocketLocal: this._scratchMagazine,
      chargingHandleSocketLocal: this._scratchChargingHandle,
    });

    ctx.viewPresenter?.syncWeaponVisuals(
      ctx.activeWeaponId,
      {
        position: { x: this.swayX, y: this.swayY, z: this.curPosZ },
        rotation: { x: rotX, y: rotY, z: rotZ },
        fov: cfg.adsFov,
        muzzleFlashIntensity: flashActive ? Math.min(1, ctx.muzzleFlashTimer / 0.055) : 0,
        visible: ctx.viewModelVisible,
        slideOrBoltRotationZ,
        slideOrBoltVisible,
      },
      slideOffsetZ,
      reloadProg,
      reloadStage,
      dt
    );
  }
}
