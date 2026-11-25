import * as THREE from 'three';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { ExplosiveManager } from '@/src/gameplay/combat/ExplosiveManager';
import { VehicleEntity, VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import {
  SustainmentContext,
  SustainmentVehicleTarget,
} from '@/src/gameplay/interactables/SustainmentEconomyManager';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { CombinedModifierEffects } from '@/src/data/challenges';
import { SoloEncounterDirector } from '@/src/gameplay/missions/SoloEncounterDirector';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { AudioManager } from '@/src/audio/AudioManager';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import { EngineRenderer } from '@/src/rendering/Renderer';
import { DeploymentMode } from '@/src/schemas/campaign.schema';
import { MissionConfig } from '@/src/schemas/mission.schema';
import { Difficulty } from '@/src/schemas/common.schema';

export interface SustainmentServiceDeps {
  player: PlayerController;
  weapons: WeaponSystem;
  explosives: ExplosiveManager;
  vehicles: VehicleManager;
  telemetry: CombatTelemetryRecorder;
  audio: AudioManager;
  renderer: EngineRenderer;
  hudPublisher: HudSnapshotPublisher;
  coordinator: CombatEngagementCoordinator;
  soloDirector: SoloEncounterDirector;
  getActiveMission: () => MissionConfig | null;
  getDeploymentMode: () => DeploymentMode;
  getDifficulty: () => Difficulty;
  getActiveModifierEffects: () => CombinedModifierEffects;
  isDownedActive: () => boolean;
  setDownedActive: (downed: boolean) => void;
  setDownedTimerSec: (sec: number) => void;
  getMissionDirector: () => MissionDirector | null;
  onStateChanged: () => void;
}

export class GameEngineSustainmentService {
  private _sustainmentPlayerVehSlot: SustainmentVehicleTarget & { _veh: VehicleEntity | null } = {
    id: '',
    alive: false,
    hostile: false,
    displayName: '',
    health: 0,
    maxHealth: 1,
    speed: 0,
    position: new THREE.Vector3(),
    turretAmmo: 0,
    maxTurretAmmo: 0,
    lastDamagedAtSec: 0,
    _veh: null,
    repairAndRearm: (hullFraction, turretAmmoFraction) =>
      this._sustainmentPlayerVehSlot._veh
        ? this.deps.vehicles.repairAndRearmVehicle(
            this._sustainmentPlayerVehSlot._veh,
            hullFraction,
            turretAmmoFraction
          )
        : { hullAdded: 0, turretAmmoAdded: 0, alreadyFull: false },
  };

  private _sustainmentNearbyVehSlot: SustainmentVehicleTarget & { _veh: VehicleEntity | null } = {
    id: '',
    alive: false,
    hostile: false,
    displayName: '',
    health: 0,
    maxHealth: 1,
    speed: 0,
    position: new THREE.Vector3(),
    turretAmmo: 0,
    maxTurretAmmo: 0,
    lastDamagedAtSec: 0,
    _veh: null,
    repairAndRearm: (hullFraction, turretAmmoFraction) =>
      this._sustainmentNearbyVehSlot._veh
        ? this.deps.vehicles.repairAndRearmVehicle(
            this._sustainmentNearbyVehSlot._veh,
            hullFraction,
            turretAmmoFraction
          )
        : { hullAdded: 0, turretAmmoAdded: 0, alreadyFull: false },
  };

  private _sustainmentCtxScratch: SustainmentContext | null = null;

  constructor(private readonly deps: SustainmentServiceDeps) {}

  private fillSustainmentVehicleSlot(
    slot: SustainmentVehicleTarget & { _veh: VehicleEntity | null },
    veh: VehicleEntity | null
  ): SustainmentVehicleTarget | null {
    slot._veh = veh;
    if (!veh) return null;
    slot.id = veh.id;
    slot.alive = veh.alive;
    slot.hostile = veh.hostile;
    slot.displayName = veh.displayName;
    slot.health = veh.health;
    slot.maxHealth = veh.maxHealth;
    slot.speed = veh.speed;
    slot.position = veh.position;
    slot.turretAmmo = veh.turretAmmo;
    slot.maxTurretAmmo = veh.maxTurretAmmo;
    slot.lastDamagedAtSec = veh.lastDamagedAtSec;
    return slot;
  }

  public buildSustainmentContext(): SustainmentContext {
    const playerVeh = this.deps.vehicles.getPlayerVehicle();
    const nearbyFriendly = !playerVeh
      ? this.deps.vehicles.getNearestFriendlyVehicle(this.deps.player.position, 7.5)
      : null;
    const pTarget = this.fillSustainmentVehicleSlot(this._sustainmentPlayerVehSlot, playerVeh);
    const nTarget = this.fillSustainmentVehicleSlot(this._sustainmentNearbyVehSlot, nearbyFriendly);
    const diff = this.deps.getDifficulty();
    const nowSec = this.deps.telemetry.getElapsedSec();
    const scale = this.deps.getActiveModifierEffects().ammoGrantScale;
    if (!this._sustainmentCtxScratch) {
      this._sustainmentCtxScratch = {
        player: this.deps.player,
        weapons: this.deps.weapons,
        explosives: this.deps.explosives,
        playerVehicle: pTarget,
        nearbyFriendlyVehicle: nTarget,
        difficulty: diff,
        nowSec,
        ammoGrantScale: scale,
      };
    } else {
      this._sustainmentCtxScratch.player = this.deps.player;
      this._sustainmentCtxScratch.weapons = this.deps.weapons;
      this._sustainmentCtxScratch.explosives = this.deps.explosives;
      this._sustainmentCtxScratch.playerVehicle = pTarget;
      this._sustainmentCtxScratch.nearbyFriendlyVehicle = nTarget;
      this._sustainmentCtxScratch.difficulty = diff;
      this._sustainmentCtxScratch.nowSec = nowSec;
      this._sustainmentCtxScratch.ammoGrantScale = scale;
    }
    return this._sustainmentCtxScratch;
  }

  public triggerSoloSelfRecovery(): boolean {
    if (
      this.deps.getDeploymentMode() !== 'solo' ||
      !this.deps.getActiveMission() ||
      !this.deps.isDownedActive() ||
      this.deps.player.alive
    ) {
      return false;
    }
    const outcome = this.deps.soloDirector.useTraumaSelfRecovery();
    if (!outcome.ok) return false;

    this.deps.player.applyCheckpointVitals(outcome.restoredHealth, outcome.restoredArmor);
    this.deps.setDownedActive(false);
    this.deps.setDownedTimerSec(0);
    this.deps.renderer.camera.rotation.z = 0;
    this.deps.hudPublisher.publishDownedState(null, 0, true);
    this.deps.coordinator.setSoloConstraints(this.deps.soloDirector.getEngagementConstraints());
    this.deps.audio.play2D('ui_click', 5, 0.55);
    this.deps.getMissionDirector()?.showAlert(
      'EMERGENCY TRAUMA INJECTOR DEPLOYED — REPOSITION TO COVER',
      3.0
    );
    this.deps.onStateChanged();
    return true;
  }
}
