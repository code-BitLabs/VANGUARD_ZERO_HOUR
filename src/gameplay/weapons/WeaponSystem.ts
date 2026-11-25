import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import type { IResettable } from '@/src/core/contracts/IResettable';
import { WEAPON_BY_ID, WEAPON_CATALOG } from '@/src/data/weapons';
import { VFXPool } from '@/src/effects/VFXPool';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { LockOnState } from '@/src/schemas/events.schema';
import {
  MissionConfig,
  ObjectiveActionMetadata,
  ObjectiveType,
} from '@/src/schemas/mission.schema';
import { FireMode, WeaponId, WeaponUpgradeKey } from '@/src/schemas/weapon.schema';
import type { ProgressionSave } from '@/src/schemas/save.schema';

const ALL_WEAPON_SLOTS: readonly WeaponId[] = WEAPON_CATALOG.map((w) => w.id);
import type {
  InputQueryPort,
  WeaponProgressionPort,
  MotionScaleSettings,
} from '@/src/gameplay/contracts/GameplayPorts';
import { DEFAULT_MOTION_SCALE_SETTINGS } from '@/src/gameplay/contracts/GameplayPorts';
import {
  isWeaponRelevantForCheckpointAmmoFloor,
  MissionCheckpointSnapshot,
  WeaponAmmoRecord,
} from '@/src/gameplay/missions/MissionCheckpoint';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { HomingTarget, ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import {
  WEAPON_ANIM_PROFILES,
} from './WeaponAnimProfiles';
import {
  computeCurrentReloadStage,
} from './WeaponActionFsm';
import {
  tickRecoilDecay,
} from './WeaponRecoilAndSpread';
import type { IWeaponViewPresenter, WeaponReloadStage } from '@/src/gameplay/contracts/WeaponViewContracts';
import { FirstPersonAnimationGraph } from '@/src/gameplay/player/FirstPersonAnimationGraph';
import {
  ResolvedWeaponProfile,
  resolveWeaponConfig,
} from '@/src/campaign/AttachmentCompositionEngine';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import { WeaponViewModelAnimator } from './WeaponViewModelAnimator';
import { WeaponTargetingGuidance } from './WeaponTargetingGuidance';
import {
  WeaponBallisticsCoordinator,
  EnemyHitboxZone,
  HitscanTarget,
  WeaponCombatVfxHooks,
} from './WeaponBallisticsCoordinator';

export type { EnemyHitboxZone, HitscanTarget, WeaponCombatVfxHooks };

export interface WeaponRuntimeState {
  config: ResolvedWeaponProfile;
  ammoInMag: number;
  magSize: number;
  reserveAmmo: number;
  fireModeIndex: number;
  fireCooldownSec: number;
}

export class WeaponSystem implements IResettable {
  public rng: SimulationRng = new SimulationRng(1337);
  private accumulatedSimTime = 0;
  private progressionPort?: WeaponProgressionPort;
  public motionSettings: MotionScaleSettings = DEFAULT_MOTION_SCALE_SETTINGS;

  private readonly guidance: WeaponTargetingGuidance;
  private readonly animator = new WeaponViewModelAnimator();
  private readonly ballistics: WeaponBallisticsCoordinator;

  private readonly _grenadeRayOrigin = new THREE.Vector3();
  private readonly _grenadeRayDir = new THREE.Vector3();
  private readonly _grenadeMuzzle = new THREE.Vector3();

  public setProgressionPort(port?: WeaponProgressionPort): void {
    this.progressionPort = port;
  }

  public setMotionSettings(settings: MotionScaleSettings): void {
    this.motionSettings = settings;
  }

  private getProgressionSave(): Pick<ProgressionSave, 'weaponUpgrades' | 'weaponAttachments'> {
    return (
      this.progressionPort?.getSaveSnapshot() ?? {
        weaponUpgrades: {} as any,
        weaponAttachments: {} as any,
      }
    );
  }

  private spendRequisition(cost: number): boolean {
    if (cost <= 0) return true;
    return this.progressionPort?.spendRequisition(cost) ?? true;
  }

  private getUpgradeLevel(weaponId: WeaponId, stat: WeaponUpgradeKey): number {
    return this.progressionPort?.getUpgradeLevel(weaponId, stat) ?? 0;
  }
  private weapons = new Map<WeaponId, WeaponRuntimeState>();
  private activeWeaponId: WeaponId = 'assault_rifle';
  private previousPrimaryWeaponId: WeaponId = 'assault_rifle';
  /** TRN-38: Carried weapon slots for the active mission (null = full 9-weapon sandbox access) */
  private carriedMissionSlots: WeaponId[] | null = null;
  private viewPresenter?: IWeaponViewPresenter;
  private viewModelSceneRef?: THREE.Scene;
  private viewModelContainer = new THREE.Group();

  private burstRemaining = 0;
  private reloadTimer = 0;
  private activeReloadTotalSec = 0;
  private isTacticalReload = false;
  private shotgunShellIntervalSec = 0;
  private shotgunShellAccumSec = 0;
  public isReloading = false;
  private equipTimer = 0;
  private sprintToFireTimer = 0;
  private wasSprinting = false;
  private muzzleFlashTimer = 0;
  public recoilKickZ = 0;
  public recoilKickPitch = 0;
  public recoilKickRoll = 0;
  public recoilRollSign = 1;
  private shotAnimAge = 99;
  private lastReloadStage: 'READY' | 'MAG_OUT' | 'MAG_IN' | 'CHAMBER' = 'READY';
  private postShotCycleSoundPlayed = true;

  public isAds = false;
  public isScoped = false;
  public shotsFired = 0;
  public shotsHit = 0;
  public readonly enemyZoneHits: Record<EnemyHitboxZone, number> = {
    head: 0,
    upper_torso: 0,
    lower_body: 0,
  };
  private headshotDamageScale = 1.0;
  private bodyDamageScale = 1.0;

  public requestReload(): boolean {
    const state = this.getActiveState();
    const cfg = state.config;
    if (
      this.isReloading ||
      this.equipTimer > 0 ||
      state.ammoInMag >= state.magSize ||
      state.reserveAmmo <= 0
    ) {
      return false;
    }
    this.isReloading = true;
    const isShotgunShellReload = cfg.id === 'shotgun';
    const tactical = state.ammoInMag > 0 && cfg.category !== 'launcher' && !isShotgunShellReload;
    this.isTacticalReload = tactical;
    if (isShotgunShellReload) {
      const needed = Math.max(1, state.magSize - state.ammoInMag);
      const toLoad = Math.max(1, Math.min(needed, state.reserveAmmo));
      const totalShotgunSec = Math.max(
        0.55,
        cfg.reloadTimeSec * (toLoad / Math.max(1, state.magSize))
      );
      this.activeReloadTotalSec = totalShotgunSec;
      this.reloadTimer = totalShotgunSec;
      this.shotgunShellIntervalSec = totalShotgunSec / toLoad;
      this.shotgunShellAccumSec = 0;
    } else {
      const totalMagSec = tactical ? cfg.reloadTimeSec * 0.8 : cfg.reloadTimeSec * 1.05;
      this.activeReloadTotalSec = totalMagSec;
      this.reloadTimer = totalMagSec;
    }
    this.lastReloadStage = 'MAG_OUT';
    this.audio.playReloadStageFoley(cfg.id, 'MAG_OUT');
    return true;
  }

  public fireOnce(
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    hitscanTargets: HitscanTarget[],
    onDestructibleHit: (colliderId: string, damage: number) => void
  ): boolean {
    const state = this.getActiveState();
    if (
      state.ammoInMag <= 0 ||
      state.fireCooldownSec > 0 ||
      this.isReloading ||
      this.equipTimer > 0
    ) {
      return false;
    }
    this.fireShot(state, player, camera, collision, hitscanTargets, onDestructibleHit);
    return true;
  }

  setDamageModifiers(headshotScale: number, bodyScale: number): void {
    this.headshotDamageScale = Math.max(0.5, Math.min(2.5, headshotScale));
    this.bodyDamageScale = Math.max(0.4, Math.min(2.0, bodyScale));
  }


  private combatVfxHooks: WeaponCombatVfxHooks | null = null;

  setCombatVfxHooks(hooks: WeaponCombatVfxHooks | null): void {
    this.combatVfxHooks = hooks;
  }

  constructor(
    viewModelScene: THREE.Scene | undefined,
    private readonly audio: AudioManager,
    private readonly vfx: VFXPool,
    private readonly projectiles: ProjectileManager,
    progressionPort?: WeaponProgressionPort,
    viewPresenter?: IWeaponViewPresenter
  ) {
    this.guidance = new WeaponTargetingGuidance(this.audio);
    this.ballistics = new WeaponBallisticsCoordinator(
      this.rng,
      this.audio,
      this.vfx,
      this.projectiles
    );
    this.progressionPort = progressionPort;
    this.viewPresenter = viewPresenter;
    this.viewPresenter?.init(ALL_WEAPON_SLOTS);
    if (viewModelScene && !viewPresenter) {
      this.viewModelSceneRef = viewModelScene;
      this.viewModelSceneRef.add(this.viewModelContainer);
    }
    this.resetLoadout();
  }

  public setViewPresenter(presenter: IWeaponViewPresenter): void {
    this.viewPresenter = presenter;
    this.viewPresenter.init(ALL_WEAPON_SLOTS);
  }

  public getViewPresenter(): IWeaponViewPresenter | undefined {
    return this.viewPresenter;
  }

  public get rigs(): Map<WeaponId, any> | undefined {
    return (this.viewPresenter as any)?.rigs;
  }

  public reset(): void {
    this.animator.reset();
    this.guidance.reset();
    this.viewPresenter?.reset();
    this.resetLoadout();
  }

  resetLoadout(preferredId: WeaponId = 'assault_rifle', carriedSlots?: readonly WeaponId[] | null): void {
    this.weapons.clear();
    const saveState = this.getProgressionSave();
    this.carriedMissionSlots =
      carriedSlots && carriedSlots.length > 0 ? Array.from(new Set(carriedSlots)) : null;

    for (const cfg of WEAPON_CATALOG) {
      const upgrades = saveState.weaponUpgrades[cfg.id];
      const equippedAttachments = saveState.weaponAttachments?.[cfg.id];
      const resolved = resolveWeaponConfig(cfg, upgrades, equippedAttachments);
      const capLv = upgrades?.capacity ?? 0;
      const magSize = resolved.magazineSize;
      const reserveAmmo = Math.round(cfg.reserveAmmo * (1 + capLv * 0.12));
      this.weapons.set(cfg.id, {
        config: resolved,
        ammoInMag: magSize,
        magSize,
        reserveAmmo,
        fireModeIndex: 0,
        fireCooldownSec: 0,
      });
    }
    this.isReloading = false;
    this.reloadTimer = 0;
    this.activeReloadTotalSec = 0;
    this.accumulatedSimTime = 0;
    this.isTacticalReload = false;
    this.shotgunShellIntervalSec = 0;
    this.shotgunShellAccumSec = 0;
    this.lastReloadStage = 'READY';
    this.postShotCycleSoundPlayed = true;
    this.audio.cancelReloadFoley();
    this.burstRemaining = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.enemyZoneHits.head = 0;
    this.enemyZoneHits.upper_torso = 0;
    this.enemyZoneHits.lower_body = 0;
    const initialWeapon =
      this.carriedMissionSlots && !this.carriedMissionSlots.includes(preferredId)
        ? this.carriedMissionSlots[0]
        : preferredId;
    this.selectWeapon(initialWeapon, true);
  }

  getCarriedMissionSlots(): readonly WeaponId[] {
    return this.carriedMissionSlots ?? ALL_WEAPON_SLOTS;
  }

  isWeaponEquippedInMissionKit(id: WeaponId): boolean {
    if (!this.carriedMissionSlots) return true;
    return this.carriedMissionSlots.includes(id);
  }

  /**
   * TRN-38: Controlled field weapon swap at a designated Sustainment Station.
   * Swaps a carried weapon slot for any weapon in the 9-weapon campaign arsenal
   * for a balanced REQ cost (or reserve-ammo trade-off when REQ is skipped).
   */
  swapWeaponAtSupplyStation(params: {
    replaceSlotIndex: number;
    nextWeaponId: WeaponId;
    reqCost?: number;
    useAmmoTradeoffIfLowReq?: boolean;
  }): { ok: boolean; message: string } {
    if (!this.weapons.has(params.nextWeaponId)) {
      return { ok: false, message: 'Unknown weapon.' };
    }
    const slots = this.carriedMissionSlots
      ? [...this.carriedMissionSlots]
      : ['assault_rifle', 'pistol', 'rocket_launcher'] as WeaponId[];

    const idx = Math.max(0, Math.min(slots.length - 1, params.replaceSlotIndex));
    if (slots.includes(params.nextWeaponId)) {
      this.selectWeapon(params.nextWeaponId, false);
      return { ok: true, message: `${WEAPON_BY_ID[params.nextWeaponId].shortName} already in kit — equipped.` };
    }

    const cost = params.reqCost ?? 60;
    const paidReq = cost <= 0 ? true : this.spendRequisition(cost);
    if (!paidReq) {
      if (!params.useAmmoTradeoffIfLowReq) {
        return { ok: false, message: `Requires ${cost} REQ for field armory swap.` };
      }
      // Reserve-ammo trade-off: swapped weapon enters with 60% reserve instead of 100%
      const nextSt = this.weapons.get(params.nextWeaponId)!;
      nextSt.reserveAmmo = Math.max(nextSt.magSize, Math.floor(nextSt.reserveAmmo * 0.6));
    }

    slots[idx] = params.nextWeaponId;
    this.carriedMissionSlots = slots;
    this.selectWeapon(params.nextWeaponId, false);
    return {
      ok: true,
      message: paidReq
        ? `Field Swap: ${WEAPON_BY_ID[params.nextWeaponId].shortName} (-${cost} REQ).`
        : `Field Swap: ${WEAPON_BY_ID[params.nextWeaponId].shortName} (60% reserve trade-off).`,
    };
  }

  getActiveWeaponSoundRadiusMeters(): number {
    return this.getActiveState().config.soundRadiusMeters;
  }

  isActiveWeaponSuppressed(): boolean {
    return this.getActiveState().config.isSuppressed;
  }


  resupplyAll(): void {
    for (const state of this.weapons.values()) {
      const capLv = this.getUpgradeLevel(state.config.id, 'capacity');
      const baseReserve = Math.round(state.config.reserveAmmo * (1 + capLv * 0.12));
      state.reserveAmmo = Math.max(state.reserveAmmo, baseReserve);
    }
  }

  /**
   * Authoritative weapon-specific resupply with separate ballistic vs explosive ordnance caps.
   * Never exceeds each weapon's upgraded maxReserve; supports dry-run capacity check.
   */
  resupplyWeapons(opts: {
    ballisticReserveFraction: number;
    explosiveRoundsPerLauncher: number;
    onlyCheckCapacity?: boolean;
  }): {
    ballisticRoundsAdded: number;
    explosiveRoundsAdded: number;
    weaponsReplenished: number;
    alreadyFull: boolean;
  } {
    let ballisticRoundsAdded = 0;
    let explosiveRoundsAdded = 0;
    let weaponsReplenished = 0;
    const isExplosiveWeapon = (id: WeaponId): boolean =>
      id === 'grenade_launcher' || id === 'rocket_launcher' || id === 'guided_missile';

    for (const state of this.weapons.values()) {
      const capLv = this.getUpgradeLevel(state.config.id, 'capacity');
      const maxReserve = Math.round(state.config.reserveAmmo * (1 + capLv * 0.12));
      const deficit = Math.max(0, maxReserve - state.reserveAmmo);
      if (deficit <= 0) continue;

      if (isExplosiveWeapon(state.config.id)) {
        const grantPerType =
          state.config.id === 'grenade_launcher'
            ? Math.max(1, opts.explosiveRoundsPerLauncher * 2)
            : Math.max(1, opts.explosiveRoundsPerLauncher);
        const added = Math.min(deficit, grantPerType);
        if (added > 0) {
          if (!opts.onlyCheckCapacity) {
            state.reserveAmmo += added;
          }
          explosiveRoundsAdded += added;
          weaponsReplenished++;
        }
      } else {
        const fractionGrant = Math.ceil(maxReserve * Math.max(0.1, opts.ballisticReserveFraction));
        const minGrant = Math.max(state.magSize, fractionGrant);
        const added = Math.min(deficit, minGrant);
        if (added > 0) {
          if (!opts.onlyCheckCapacity) {
            state.reserveAmmo += added;
          }
          ballisticRoundsAdded += added;
          weaponsReplenished++;
        }
      }
    }

    return {
      ballisticRoundsAdded,
      explosiveRoundsAdded,
      weaponsReplenished,
      alreadyFull: ballisticRoundsAdded === 0 && explosiveRoundsAdded === 0,
    };
  }

  getActiveWeaponId(): WeaponId {
    return this.activeWeaponId;
  }

  hasAnyHeavyOrdnanceAmmo(): boolean {
    const heavyIds: WeaponId[] = ['rocket_launcher', 'guided_missile', 'grenade_launcher'];
    for (const id of heavyIds) {
      if (!this.isWeaponEquippedInMissionKit(id)) continue;
      const st = this.weapons.get(id);
      if (st && st.ammoInMag + st.reserveAmmo > 0) {
        return true;
      }
    }
    return false;
  }

  captureAmmoSnapshot(): {
    activeWeaponId: WeaponId;
    weaponAmmoState: Partial<Record<WeaponId, WeaponAmmoRecord>>;
  } {
    const weaponAmmoState: Partial<Record<WeaponId, WeaponAmmoRecord>> = {};
    for (const [id, st] of this.weapons.entries()) {
      weaponAmmoState[id] = {
        mag: st.ammoInMag,
        reserve: st.reserveAmmo,
      };
    }
    return {
      activeWeaponId: this.activeWeaponId,
      weaponAmmoState,
    };
  }

  restoreCheckpointLoadout(
    snapshot: MissionCheckpointSnapshot,
    mission: MissionConfig,
    incompleteObjectives: ReadonlyArray<{ type: ObjectiveType; actionMeta?: ObjectiveActionMetadata }>,
    availableWeaponIds?: ReadonlySet<WeaponId>
  ): void {
    this.isReloading = false;
    this.reloadTimer = 0;
    this.activeReloadTotalSec = 0;
    this.accumulatedSimTime = 0;
    this.isTacticalReload = false;
    this.shotgunShellIntervalSec = 0;
    this.shotgunShellAccumSec = 0;
    this.lastReloadStage = 'READY';
    this.postShotCycleSoundPlayed = true;
    this.audio.cancelReloadFoley();
    this.burstRemaining = 0;
    for (const st of this.weapons.values()) {
      st.fireCooldownSec = 0;
    }
    this.equipTimer = 0;
    this.sprintToFireTimer = 0;
    this.guidance.reset();

    for (const [id, st] of this.weapons.entries()) {
      if (availableWeaponIds && !availableWeaponIds.has(id)) {
        // Locked/unavailable weapons are never granted or modified
        continue;
      }
      const capLv = this.getUpgradeLevel(id, 'capacity');
      const maxReserve = Math.round(st.config.reserveAmmo * (1 + capLv * 0.12));
      const saved = snapshot.weaponAmmoState[id];

      let mag = saved ? Math.min(st.magSize, Math.max(0, Math.round(saved.mag))) : st.magSize;
      let reserve = saved ? Math.min(maxReserve, Math.max(0, Math.round(saved.reserve))) : maxReserve;

      if (
        isWeaponRelevantForCheckpointAmmoFloor(
          id,
          mission,
          incompleteObjectives,
          snapshot.activeWeaponId
        )
      ) {
        mag = st.magSize;
        const minReserve =
          id === 'rocket_launcher' || id === 'guided_missile'
            ? Math.min(maxReserve, 3)
            : Math.min(maxReserve, Math.ceil(maxReserve * 0.5));
        reserve = Math.max(reserve, minReserve);
      }

      st.ammoInMag = mag;
      st.reserveAmmo = reserve;
    }

    const canSelectSaved =
      this.weapons.has(snapshot.activeWeaponId) &&
      (!availableWeaponIds || availableWeaponIds.has(snapshot.activeWeaponId));
    if (canSelectSaved) {
      this.selectWeapon(snapshot.activeWeaponId, true);
    } else if (!availableWeaponIds || availableWeaponIds.has('assault_rifle')) {
      this.selectWeapon('assault_rifle', true);
    } else if (!availableWeaponIds || availableWeaponIds.has('pistol')) {
      this.selectWeapon('pistol', true);
    }
  }

  selectWeapon(id: WeaponId, instant = false): void {
    if (!this.weapons.has(id)) return;
    if (this.carriedMissionSlots && !this.carriedMissionSlots.includes(id)) return;
    if (this.activeWeaponId !== 'rocket_launcher' && this.activeWeaponId !== 'guided_missile') {
      this.previousPrimaryWeaponId = this.activeWeaponId;
    }

    this.activeWeaponId = id;
    const animProf = WEAPON_ANIM_PROFILES[id];
    const hip = animProf.hipPos;
    if (instant) {
      this.animator.swayX = hip[0];
      this.animator.swayY = hip[1];
      this.animator.curPosZ = hip[2];
      this.animator.equipDropOffset = 0;
    } else {
      this.animator.equipDropOffset = 1;
      this.animator.swayX = hip[0];
      this.animator.swayY = hip[1] - 0.28;
      this.animator.curPosZ = hip[2];
    }

    if (this.isReloading || this.lastReloadStage !== 'READY') {
      this.audio?.cancelReloadFoley();
      this.animator.animGraph.handleInterruption('weapon_switch_cancels_reload', this.lastReloadStage);
    }
    this.isReloading = false;
    this.reloadTimer = 0;
    this.activeReloadTotalSec = 0;
    this.accumulatedSimTime = 0;
    this.isTacticalReload = false;
    this.shotgunShellIntervalSec = 0;
    this.shotgunShellAccumSec = 0;
    this.lastReloadStage = 'READY';
    this.postShotCycleSoundPlayed = true;
    this.animator.reloadBlend = 0;
    this.burstRemaining = 0;
    this.recoilKickZ = 0;
    this.recoilKickPitch = 0;
    this.recoilKickRoll = 0;
    this.muzzleFlashTimer = 0;
    this.shotAnimAge = 99;
    this.viewPresenter?.triggerMuzzleFlash(id, 0);
    this.viewPresenter?.setActiveWeapon?.(id);
    const nextState = this.weapons.get(id);
    this.equipTimer = instant ? 0 : (nextState?.config.equipTimeSec ?? WEAPON_BY_ID[id].equipTimeSec);
    if (instant && nextState) {
      nextState.fireCooldownSec = 0;
    }
    this.animator.adsBlend = 0;
    this.guidance.reset();
  }

  getActiveState(): WeaponRuntimeState {
    return this.weapons.get(this.activeWeaponId)!;
  }

  getWeaponState(id: WeaponId): WeaponRuntimeState | undefined {
    return this.weapons.get(id);
  }

  getPreviousPrimaryWeaponId(): WeaponId {
    return this.previousPrimaryWeaponId;
  }

  getActiveFireMode(): FireMode {
    const st = this.getActiveState();
    return st.config.fireModes[st.fireModeIndex % st.config.fireModes.length];
  }

  getLockOnState(): LockOnState {
    return this.guidance.getLockOnState();
  }

  getReloadProgress(): number {
    if (!this.isReloading) return 0;
    const st = this.getActiveState();
    const total = Math.max(0.05, this.activeReloadTotalSec || st.config.reloadTimeSec);
    return Math.min(1, Math.max(0, 1 - this.reloadTimer / total));
  }

  isTacticalReloadActive(): boolean {
    return this.isReloading && this.isTacticalReload;
  }

  getReloadStage(): WeaponReloadStage {
    if (!this.isReloading) return 'READY';
    return computeCurrentReloadStage({
      isReloading: this.isReloading,
      reloadTimer: this.reloadTimer,
      activeReloadTotalSec: this.activeReloadTotalSec,
      isTacticalReload: this.isTacticalReload,
      shotgunShellIntervalSec: this.shotgunShellIntervalSec,
      shotgunShellAccumSec: this.shotgunShellAccumSec,
      lastReloadStage: this.lastReloadStage,
      equipTimer: this.equipTimer,
      burstRemaining: this.burstRemaining,
      sprintToFireTimer: this.sprintToFireTimer,
    });
  }

  getEquipTimerSec(): number {
    return this.equipTimer;
  }

  getAnimationGraph(): FirstPersonAnimationGraph {
    return this.animator.animGraph;
  }

  getViewModelRig(id: WeaponId): unknown {
    return (this.viewPresenter as any)?.getRig?.(id);
  }

  update(
    dt: number,
    input: InputQueryPort,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    hitscanTargets: HitscanTarget[],
    lockCandidates: Array<HomingTarget & { label: string }>,
    onDestructibleHit: (colliderId: string, damage: number) => void,
    inVehicle: boolean,
    simTimeSec?: number,
    rng?: SimulationRng
  ): void {
    if (simTimeSec !== undefined) {
      this.accumulatedSimTime = simTimeSec;
    } else {
      this.accumulatedSimTime += dt;
    }
    if (rng) {
      this.rng = rng;
    }
    const state = this.getActiveState();
    const cfg = state.config;

    // Life safety: dead player cannot cycle, fire, or reload weapons
    if (!player.alive) {
      if (this.isReloading || this.lastReloadStage !== 'READY') {
        this.isReloading = false;
        this.reloadTimer = 0;
        this.lastReloadStage = 'READY';
        this.audio.cancelReloadFoley();
      }
      this.viewPresenter?.triggerMuzzleFlash(this.activeWeaponId, 0);
      return;
    }

    // Weapon slot hotkeys 1..9 or queued virtual slot
    const queuedSlot = input.consumeQueuedWeaponSlot();
    if (queuedSlot !== null && !inVehicle) {
      const w = WEAPON_CATALOG.find((x) => x.slot === queuedSlot);
      if (w && this.isWeaponEquippedInMissionKit(w.id) && w.id !== this.activeWeaponId) {
        this.selectWeapon(w.id);
        this.updateViewModelTransform(dt, player, inVehicle);
        return;
      }
    }
    if (!inVehicle) {
      for (let i = 1; i <= 9; i++) {
        if (input.wasKeyPressed?.(`Digit${i}`)) {
          const w = WEAPON_CATALOG.find((x) => x.slot === i);
          if (w && this.isWeaponEquippedInMissionKit(w.id) && w.id !== this.activeWeaponId) {
            this.selectWeapon(w.id);
            this.updateViewModelTransform(dt, player, inVehicle);
            return;
          }
        }
      }
    }

    // Mouse wheel or virtual touch weapon cycle (constrained strictly to carried mission kit)
    const wheel = input.consumeWheelDelta();
    const carriedSlots = this.getCarriedMissionSlots();
    if (wheel !== 0 && !inVehicle && carriedSlots.length > 0) {
      const idx = carriedSlots.indexOf(this.activeWeaponId);
      const step = wheel > 0 ? 1 : -1;
      const nextIdx = (idx + step + carriedSlots.length) % carriedSlots.length;
      this.selectWeapon(carriedSlots[nextIdx]);
      this.updateViewModelTransform(dt, player, inVehicle);
      return;
    }

    // Hide viewmodel while driving a vehicle
    this.viewPresenter?.setVisible(!inVehicle && !this.isScoped);
    if (inVehicle) {
      if (this.isReloading || this.lastReloadStage !== 'READY') {
        this.isReloading = false;
        this.reloadTimer = 0;
        this.lastReloadStage = 'READY';
        this.audio.cancelReloadFoley();
      }
      this.isAds = false;
      this.isScoped = false;
      this.viewPresenter?.triggerMuzzleFlash(this.activeWeaponId, 0);
      return;
    }

    // Fire mode cycle [B]
    if (input.wasActionPressed('fireMode') && cfg.fireModes.length > 1) {
      state.fireModeIndex = (state.fireModeIndex + 1) % cfg.fireModes.length;
      this.audio.play2D('ui_click', 3, 0.35);
    }

    // Grenade throw [G]
    if (input.wasActionPressed('grenade') && player.grenades > 0) {
      player.grenades--;
      this._grenadeRayOrigin.copy(camera.position);
      camera.getWorldDirection(this._grenadeRayDir);
      this._grenadeRayDir.y += 0.22;
      this._grenadeRayDir.normalize();
      this._grenadeMuzzle.copy(this._grenadeRayOrigin).addScaledVector(this._grenadeRayDir, 0.7);
      this.projectiles.spawn({
        kind: 'hand_grenade',
        fromPlayer: true,
        origin: this._grenadeMuzzle,
        direction: this._grenadeRayDir,
        speed: 22,
        damage: 175,
        blastRadius: 7.5,
      });
      this.audio.play2D('reload', 5, 0.45);
    }

    // Tick down cyclic/bolt cooldowns across ALL weapons so holstered bolt cycles continue while sidearm draws freely
    for (const st of this.weapons.values()) {
      if (st.fireCooldownSec > 0) {
        st.fireCooldownSec = Math.max(0, st.fireCooldownSec - dt);
      }
    }
    this.equipTimer = Math.max(0, this.equipTimer - dt);
    this.shotAnimAge = Math.min(10, this.shotAnimAge + dt);
    if (player.isSprinting) {
      this.sprintToFireTimer = cfg.sprintToFireSec;
    } else if (this.wasSprinting && !player.isSprinting) {
      this.sprintToFireTimer = Math.max(0, cfg.sprintToFireSec - dt);
    } else {
      this.sprintToFireTimer = Math.max(0, this.sprintToFireTimer - dt);
    }
    this.wasSprinting = player.isSprinting;
    this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
    tickRecoilDecay(this, dt);

    // Post-shot mechanical bolt / pump cycle Foley synchronized with viewmodel action timing
    if (!this.postShotCycleSoundPlayed && !this.isReloading) {
      if (this.activeWeaponId === 'sniper_rifle' && this.shotAnimAge >= 0.14) {
        this.postShotCycleSoundPlayed = true;
        this.audio.play2D('bolt_cycle', 6, 0.54);
        player.emitAcousticEvent(5.5, this.accumulatedSimTime);
      } else if (this.activeWeaponId === 'shotgun' && this.shotAnimAge >= 0.08) {
        this.postShotCycleSoundPlayed = true;
        this.audio.play2D('pump_cycle', 6, 0.54);
        player.emitAcousticEvent(5.5, this.accumulatedSimTime);
      }
    }

    // Firing mode & trigger state (evaluated ahead of reload completion so shotgun reload can be fire-interrupted)
    const mode = this.getActiveFireMode();
    const wantsFire =
      mode === 'auto'
        ? input.isActionHeld('fire') || input.wasActionPressed('fire')
        : mode === 'burst'
          ? input.wasActionPressed('fire') || this.burstRemaining > 0
          : input.wasActionPressed('fire');

    // Shotgun shell-by-shell fire interrupt when at least one shell is ready in tube
    if (
      this.isReloading &&
      cfg.id === 'shotgun' &&
      wantsFire &&
      !player.isVaulting &&
      state.ammoInMag > 0 &&
      state.fireCooldownSec <= 0 &&
      this.equipTimer <= 0
    ) {
      const interruptedStage = this.lastReloadStage;
      this.isReloading = false;
      this.reloadTimer = 0;
      this.activeReloadTotalSec = 0;
      this.isTacticalReload = false;
      this.shotgunShellIntervalSec = 0;
      this.shotgunShellAccumSec = 0;
      this.lastReloadStage = 'READY';
      this.audio.cancelReloadFoley();
      this.animator.animGraph.handleInterruption('weapon_switch_cancels_reload', interruptedStage);
    }

    // Reload trigger & stage-synchronized Foley state machine
    if (
      !this.isReloading &&
      this.equipTimer <= 0 &&
      state.ammoInMag < state.magSize &&
      state.reserveAmmo > 0 &&
      (input.wasActionPressed('reload') ||
        (state.ammoInMag === 0 && (input.isActionHeld('fire') || input.wasActionPressed('fire'))))
    ) {
      this.isReloading = true;
      const isShotgunShellReload = cfg.id === 'shotgun';
      const tactical = state.ammoInMag > 0 && cfg.category !== 'launcher' && !isShotgunShellReload;
      this.isTacticalReload = tactical;
      if (isShotgunShellReload) {
        const needed = Math.max(1, state.magSize - state.ammoInMag);
        const toLoad = Math.max(1, Math.min(needed, state.reserveAmmo));
        const totalShotgunSec = Math.max(
          0.55,
          cfg.reloadTimeSec * (toLoad / Math.max(1, state.magSize))
        );
        this.activeReloadTotalSec = totalShotgunSec;
        this.reloadTimer = totalShotgunSec;
        this.shotgunShellIntervalSec = totalShotgunSec / toLoad;
        this.shotgunShellAccumSec = 0;
      } else {
        // Tactical reload (retained chamber round) completes ~20% faster than dry empty reload
        const totalMagSec = tactical ? cfg.reloadTimeSec * 0.8 : cfg.reloadTimeSec * 1.05;
        this.activeReloadTotalSec = totalMagSec;
        this.reloadTimer = totalMagSec;
        this.shotgunShellIntervalSec = 0;
        this.shotgunShellAccumSec = 0;
      }
      this.burstRemaining = 0;
      this.lastReloadStage = 'MAG_OUT';
      this.audio.playReloadStageFoley(cfg.id, 'MAG_OUT');
      // Distinct close-quarters mechanical sound event (separate from gunshot & bullet impact)
      player.emitAcousticEvent(5.5, this.accumulatedSimTime);
    }

    if (this.isReloading) {
      this.reloadTimer -= dt;
      if (cfg.id === 'shotgun' && this.shotgunShellIntervalSec > 0) {
        this.shotgunShellAccumSec += dt;
        while (
          this.shotgunShellAccumSec >= this.shotgunShellIntervalSec &&
          state.ammoInMag < state.magSize &&
          state.reserveAmmo > 0
        ) {
          this.shotgunShellAccumSec -= this.shotgunShellIntervalSec;
          state.ammoInMag++;
          state.reserveAmmo--;
        }
      }
      if (this.reloadTimer <= 0) {
        const needed = state.magSize - state.ammoInMag;
        const transfer = Math.min(needed, state.reserveAmmo);
        state.ammoInMag += transfer;
        state.reserveAmmo -= transfer;
        this.isReloading = false;
        this.activeReloadTotalSec = 0;
        this.isTacticalReload = false;
        this.shotgunShellIntervalSec = 0;
        this.shotgunShellAccumSec = 0;
        this.lastReloadStage = 'READY';
      } else {
        const curStage = this.getReloadStage();
        if (curStage !== this.lastReloadStage && curStage !== 'READY') {
          this.lastReloadStage = curStage;
          this.audio.playReloadStageFoley(cfg.id, curStage);
        }
      }
    }

    // ADS & Sniper Scope (entering ADS immediately cancels sprint in PlayerController; paused while vaulting)
    this.isAds = input.isActionHeld('ads') && !this.isReloading && !player.isVaulting;
    this.isScoped = this.isAds && cfg.hasOpticalScope;

    // Guided Missile Lock-On State Machine
    this.guidance.update(dt, cfg, camera, lockCandidates);

    if (
      wantsFire &&
      !player.isVaulting &&
      state.fireCooldownSec <= 0 &&
      !this.isReloading &&
      this.equipTimer <= 0 &&
      this.sprintToFireTimer <= 0 &&
      state.ammoInMag > 0
    ) {
      if (mode === 'burst' && this.burstRemaining === 0) {
        this.burstRemaining = Math.min(3, state.ammoInMag);
      }
      this.fireShot(state, player, camera, collision, hitscanTargets, onDestructibleHit);
      if (this.burstRemaining > 0) {
        this.burstRemaining--;
      }
    }

    this.updateViewModelTransform(dt, player, inVehicle);
  }

  private fireShot(
    state: WeaponRuntimeState,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    hitscanTargets: HitscanTarget[],
    onDestructibleHit: (colliderId: string, damage: number) => void
  ): void {
    const cfg = state.config;
    state.ammoInMag--;
    state.fireCooldownSec = 60 / cfg.fireRateRpm;
    this.muzzleFlashTimer = 0.055;
    this.shotAnimAge = 0;
    this.postShotCycleSoundPlayed =
      cfg.id !== 'sniper_rifle' && cfg.id !== 'shotgun';

    const res = this.ballistics.fireShot({
      config: cfg,
      player,
      camera,
      collision,
      hitscanTargets,
      isAds: this.isAds,
      lockStatus: this.guidance.lockStatus,
      lockTarget: this.guidance.lockTarget,
      headshotDamageScale: this.headshotDamageScale,
      bodyDamageScale: this.bodyDamageScale,
      accumulatedSimTime: this.accumulatedSimTime,
      motionSettings: this.motionSettings,
      recoilRollSign: this.recoilRollSign,
      combatVfxHooks: this.combatVfxHooks ?? undefined,
      onDestructibleHit,
    });

    this.recoilKickZ = Math.min(0.18, this.recoilKickZ + res.recoilKickZDelta);
    this.recoilKickPitch = Math.min(0.28, this.recoilKickPitch + res.recoilKickPitchDelta);
    this.recoilRollSign = res.nextRecoilRollSign;
    this.recoilKickRoll = res.recoilKickRoll;
    if (cfg.id === 'grenade_launcher') {
      this.animator.drumTargetAngle += Math.PI / 3;
      this.audio.play2D('drum_index', 5, 0.38);
    }
    const adsRecoilMul = this.isAds ? 0.55 : 1.0;
    this.animator.animGraph.notifyShotFired(adsRecoilMul);
    this.shotsFired++;
    this.shotsHit += res.shotsHit;
    this.enemyZoneHits.head += res.hitZoneCounts.head;
    this.enemyZoneHits.upper_torso += res.hitZoneCounts.upper_torso;
    this.enemyZoneHits.lower_body += res.hitZoneCounts.lower_body;
  }

  private updateViewModelTransform(dt: number, player: PlayerController, inVehicle: boolean = false): void {
    const st = this.weapons.get('rocket_launcher');
    this.animator.update({
      dt,
      activeWeaponId: this.activeWeaponId,
      config: this.getActiveState().config,
      player,
      inVehicle,
      isAds: this.isAds,
      isScoped: this.isScoped,
      isReloading: this.isReloading,
      reloadStage: this.getReloadStage(),
      reloadProgress: this.getReloadProgress(),
      equipTimer: this.equipTimer,
      muzzleFlashTimer: this.muzzleFlashTimer,
      recoilKickZ: this.recoilKickZ,
      recoilKickPitch: this.recoilKickPitch,
      recoilKickRoll: this.recoilKickRoll,
      shotAnimAge: this.shotAnimAge,
      viewPresenter: this.viewPresenter,
      rocketLauncherAmmoInMag: st?.ammoInMag,
    });
  }

  dispose(): void {
    this.viewPresenter?.dispose();
    if (this.viewModelSceneRef) {
      this.viewModelSceneRef.remove(this.viewModelContainer);
      this.viewModelSceneRef = undefined;
    }
    this.weapons.clear();
    this.guidance.reset();
  }
}
