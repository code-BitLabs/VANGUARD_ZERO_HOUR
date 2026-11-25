import * as THREE from 'three';
import { EnemyUnit } from '@/src/gameplay/ai/EnemyTypes';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { AudioManager } from '@/src/audio/AudioManager';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import { ENEMY_BY_ARCHETYPE } from '@/src/data/enemies';
import { ENEMY_WEAPON_PROFILES } from '@/src/schemas/combat.schema';
import { DifficultyCombatProfile } from '@/src/schemas/combat.schema';
import { AUTHORITATIVE_COMBAT_CONFIG } from '@/src/schemas/combat.schema';

export interface CombatRangedCycleDeps {
  ballistics: BallisticSolver | null;
  projectiles: ProjectileManager;
  vfx: VFXPool;
  audio: AudioManager;
  telemetry: CombatTelemetryRecorder | null;
  coordinator?: CombatEngagementCoordinator;
  rng: SimulationRng;
  tryPlayTacticalBark: (barkId: 'enemy_bark_frag' | 'enemy_bark_flank', pos: THREE.Vector3) => void;
}

export class EnemyCombatRangedCycle {
  private readonly _muzzlePos = new THREE.Vector3();
  private readonly _rocketDir = new THREE.Vector3();
  private readonly _aimTarget = new THREE.Vector3();

  constructor(private readonly deps: CombatRangedCycleDeps) {}

  public executeEnemyWeaponShot(
    u: EnemyUnit,
    cfg: (typeof ENEMY_BY_ARCHETYPE)[EnemyUnit['archetype']],
    weaponProf: (typeof ENEMY_WEAPON_PROFILES)[EnemyUnit['weaponClass']],
    diffProfile: DifficultyCombatProfile,
    dist: number,
    isSuppression: boolean,
    exposedTargetPoint: THREE.Vector3,
    player: PlayerController,
    collision: CollisionWorld
  ): void {
    const crouchYOffset = u.animCrouchBlend * 0.24;
    this._muzzlePos.set(
      u.position.x + Math.sin(u.yaw) * 0.45,
      u.position.y + 1.44 - crouchYOffset,
      u.position.z + Math.cos(u.yaw) * 0.45
    );
    u.animFireRecoilTimer = 0.095;
    u.animMuzzleFlashTimer = 0.055;
    u.muzzleFlash.visible = true;
    this.deps.vfx.spawnMuzzleLight(this._muzzlePos.x, this._muzzlePos.y, this._muzzlePos.z);

    if (isSuppression && u.lastKnownPosition) {
      const activeRng = this.deps.ballistics?.rng ?? this.deps.rng;
      const jitterX = (activeRng.next() - 0.5) * 1.1;
      const jitterZ = (activeRng.next() - 0.5) * 1.1;
      this._aimTarget.set(
        u.lastKnownPosition.x + jitterX,
        u.lastKnownPosition.y + 0.15,
        u.lastKnownPosition.z + jitterZ
      );
    } else {
      this._aimTarget.copy(exposedTargetPoint);
    }

    if (weaponProf.isProjectile || cfg.canUseRockets) {
      this._rocketDir.subVectors(this._aimTarget, this._muzzlePos).normalize();
      this.deps.projectiles.spawn({
        kind: 'enemy_rocket',
        fromPlayer: false,
        origin: this._muzzlePos,
        direction: this._rocketDir,
        speed: 36,
        damage: weaponProf.baseDamage * diffProfile.damageMultiplier,
        blastRadius: 4.8,
        sourceUnitId: u.id,
        sourceSquadId: u.squadId,
        sourceDomain: 'ground',
      });
      this.deps.audio.playSpatial(
        'shot_rocket',
        u.position.x,
        u.position.y + 1.5,
        u.position.z,
        5,
        0.55
      );
      this.deps.telemetry?.recordEvent(
        'SHOT_FIRED',
        u.id,
        u.squadId,
        'ground',
        `${u.id} fired RPG rocket`
      );
      return;
    }

    const soundId =
      u.weaponClass === 'enemy_sniper'
        ? 'shot_sniper'
        : u.weaponClass === 'enemy_shotgun'
          ? 'shot_shotgun'
          : u.weaponClass === 'enemy_lmg'
            ? 'shot_lmg'
            : 'shot_rifle';
    this.deps.audio.playSpatial(soundId, u.position.x, u.position.y + 1.5, u.position.z, 4, 0.42);

    if (this.deps.ballistics) {
      const shotRes = this.deps.ballistics.fireWeaponRay(
        {
          unitId: u.id,
          squadId: u.squadId,
          domain: 'ground',
          weaponClass: u.weaponClass,
          muzzleOrigin: this._muzzlePos,
          aimTarget: this._aimTarget,
          distanceMeters: dist,
          unitAccuracy: cfg.accuracy,
          isMoving: u.isMoving,
          aimDurationSec: u.aimDurationSec,
          burstShotIndex: u.burstShotIndex,
          isSuppressedOrStaggered: u.hitReactTimer > 0,
          isSuppressionFire: isSuppression,
          difficultyProfile: diffProfile,
          attackerArchetype: u.archetype,
          attackerName: u.displayName,
        },
        player,
        collision
      );

      u.lastSpreadRad = shotRes.spreadRad;
      if (shotRes.hitPlayer && shotRes.damageApplied > 0) {
        u.lastDamageDealt = shotRes.damageApplied;
        u.lastDamageTimeSec = this.deps.telemetry?.getElapsedSec() ?? 0;
      }
    }
  }

  public stepRangedCycle(
    u: EnemyUnit,
    cfg: (typeof ENEMY_BY_ARCHETYPE)[EnemyUnit['archetype']],
    dt: number,
    dist: number,
    rawLos: boolean,
    blockerId: string | null,
    exposedTargetPoint: THREE.Vector3,
    lkpAgeSec: number,
    diffProfile: DifficultyCombatProfile,
    player: PlayerController,
    collision: CollisionWorld
  ): void {
    const weaponProf = ENEMY_WEAPON_PROFILES[u.weaponClass];

    u.fireTimer = Math.max(0, u.fireTimer - dt);
    u.grenadeCooldown = Math.max(0, u.grenadeCooldown - dt);

    const activeLease = this.deps.coordinator ? this.deps.coordinator.getUnitLease(u.id) : null;
    const canFireDirect =
      u.state === 'ENGAGING' &&
      rawLos &&
      dist <= weaponProf.maxRangeMeters &&
      player.alive &&
      !u.isReloading &&
      u.hitReactTimer <= 0 &&
      (activeLease?.kind === 'DIRECT' || activeLease?.kind === 'HEAVY' || !this.deps.coordinator);

    const canFireSuppress =
      u.state === 'SUPPRESSING' &&
      !rawLos &&
      u.lastKnownPosition !== null &&
      lkpAgeSec <= AUTHORITATIVE_COMBAT_CONFIG.suppressionMaxAgeSec &&
      dist <= weaponProf.maxRangeMeters &&
      player.alive &&
      !u.isReloading &&
      u.hitReactTimer <= 0 &&
      activeLease?.kind === 'SUPPRESS';

    // Cover-flushing tactical frag grenade
    if (
      (u.state === 'SUPPRESSING' || u.state === 'REPOSITIONING') &&
      !rawLos &&
      u.lastKnownPosition !== null &&
      lkpAgeSec <= 4.5 &&
      dist >= 9 &&
      dist <= 26 &&
      u.grenadeCooldown <= 0 &&
      player.alive &&
      !u.isReloading &&
      u.hitReactTimer <= 0 &&
      u.archetype !== 'sniper' &&
      u.archetype !== 'rocket_trooper'
    ) {
      u.grenadeCooldown = 14.5;
      u.fireTimer = Math.max(u.fireTimer, 1.0);
      this._muzzlePos.set(u.position.x, u.position.y + 1.55, u.position.z);
      this._rocketDir.subVectors(u.lastKnownPosition, this._muzzlePos);
      const horizD = Math.max(1, Math.hypot(this._rocketDir.x, this._rocketDir.z));
      this._rocketDir.y += horizD * 0.34;
      this._rocketDir.normalize();
      this.deps.projectiles.spawn({
        kind: 'enemy_grenade',
        fromPlayer: false,
        origin: this._muzzlePos,
        direction: this._rocketDir,
        speed: Math.min(20, Math.max(11, horizD * 0.78)),
        damage: 95 * diffProfile.damageMultiplier,
        blastRadius: 6.2,
        sourceUnitId: u.id,
        sourceSquadId: u.squadId,
        sourceDomain: 'ground',
      });
      this.deps.tryPlayTacticalBark('enemy_bark_frag', u.position);
      this.deps.telemetry?.recordEvent(
        'SHOT_FIRED',
        u.id,
        u.squadId,
        'ground',
        `${u.id} threw cover-flushing frag grenade`
      );
      return;
    }

    if (
      u.state === 'ENGAGING' &&
      !rawLos &&
      player.alive &&
      !u.isReloading &&
      u.hitReactTimer <= 0 &&
      u.fireTimer <= 0
    ) {
      u.blockedShotAttempts++;
      u.fireTimer = 0.25;
      this.deps.telemetry?.recordEvent(
        'SHOT_BLOCKED_COVER',
        u.id,
        u.squadId,
        'ground',
        `${u.id} direct shot blocked during grace (blocker=${blockerId ?? 'cover'})`
      );
    }

    if (
      u.telegraphKind !== null &&
      (!canFireDirect || !rawLos || u.isReloading || u.hitReactTimer > 0)
    ) {
      u.telegraphKind = null;
      u.telegraphTimerSec = 0;
      u.telegraphDurationSec = 0;
    }

    if ((canFireDirect || canFireSuppress) && u.fireTimer <= 0) {
      const requiresTelegraph =
        canFireDirect &&
        (u.archetype === 'sniper' ||
          u.archetype === 'rocket_trooper' ||
          u.weaponClass === 'enemy_sniper' ||
          u.weaponClass === 'enemy_rocket');

      if (requiresTelegraph && u.burstShotsRemaining <= 0) {
        if (u.telegraphKind === null) {
          u.telegraphKind =
            u.archetype === 'sniper' || u.weaponClass === 'enemy_sniper' ? 'sniper' : 'rocket';
          u.telegraphDurationSec = diffProfile.sniperRocketWarningSec;
          u.telegraphTimerSec = diffProfile.sniperRocketWarningSec;
          this.deps.audio.playSpatial(
            'lock_beep',
            u.position.x,
            u.position.y + 1.5,
            u.position.z,
            6,
            0.55
          );
          return;
        }
        if (u.telegraphTimerSec > 0) {
          u.telegraphTimerSec = Math.max(0, u.telegraphTimerSec - dt);
          if (u.telegraphTimerSec > 0) {
            return;
          }
        }
        u.telegraphKind = null;
        u.telegraphDurationSec = 0;
      }

      if (u.burstShotsRemaining <= 0) {
        const activeRng = this.deps.ballistics?.rng ?? this.deps.rng;
        const minB = weaponProf.roundsPerBurstMin;
        const maxB = weaponProf.roundsPerBurstMax;
        u.burstShotsRemaining = Math.min(
          u.ammoInMag,
          minB + Math.floor(activeRng.next() * (maxB - minB + 1))
        );
        u.burstShotIndex = 0;
      }

      if (u.burstShotsRemaining > 0) {
        this.executeEnemyWeaponShot(
          u,
          cfg,
          weaponProf,
          diffProfile,
          dist,
          canFireSuppress,
          exposedTargetPoint,
          player,
          collision
        );

        u.ammoInMag--;
        u.burstShotsRemaining--;
        u.burstShotIndex++;
        u.shotsFiredSinceRelocate++;

        if (u.ammoInMag <= 0) {
          u.isReloading = true;
          u.reloadTimerSec = weaponProf.reloadDurationSec;
          u.burstShotsRemaining = 0;
          this.deps.coordinator?.releaseLease(u.id, 'magazine_empty_reload');
        } else if (u.burstShotsRemaining > 0) {
          u.fireTimer = weaponProf.shotIntervalSec;
        } else {
          const activeRng = this.deps.ballistics?.rng ?? this.deps.rng;
          const pause =
            weaponProf.burstCooldownMinSec +
            activeRng.next() *
              (weaponProf.burstCooldownMaxSec - weaponProf.burstCooldownMinSec);
          u.fireTimer = pause * diffProfile.burstPauseMultiplier;
        }
      }
    }
  }
}
