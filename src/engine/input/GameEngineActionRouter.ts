import type * as THREE from 'three';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { PlayerController } from '@/src/gameplay/player/PlayerController';
import type { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import type { WeaponSystem, HitscanTarget } from '@/src/gameplay/weapons/WeaponSystem';
import type { ExplosiveManager } from '@/src/gameplay/combat/ExplosiveManager';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { CollisionWorld } from '@/src/physics/CollisionWorld';
import type { ResourceScope } from '@/src/core/ResourceManager';
import type { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import type { MissionConfig } from '@/src/schemas/mission.schema';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { SquadCommandSource, SquadOrderType } from '@/src/schemas/events.schema';
import type { WeaponId } from '@/src/schemas/weapon.schema';
import { EXPLOSIVE_BY_ID } from '@/src/schemas/explosive.schema';
import { VEHICLE_CAMERA_MODE_LABELS } from '@/src/gameplay/vehicles/VehicleCameraRig';

export interface GameEngineActionRouterDeps {
  input: InputManager;
  player: PlayerController;
  vehicles: VehicleManager;
  weapons: WeaponSystem;
  explosives: ExplosiveManager;
  audio: AudioManager;
  camera: THREE.PerspectiveCamera;
  collisionWorld: CollisionWorld;
  isScreenPlaying(): boolean;
  getMissionDirector(): MissionDirector | null;
  getActiveMission(): MissionConfig | null;
  getDeploymentMode(): DeploymentMode;
  getEntityScope(): ResourceScope | null;
  isDeveloperMode(): boolean;
  isSandboxAuthorized(): boolean;
  getRequisitionPoints(): number;
  spendRequisition(cost: number): boolean;
  isDowned(): boolean;
  triggerSoloRecovery(): boolean;
  tryContextualInteract(): boolean;
  showAlert(message: string, durationSec?: number): void;
  issueSquadCommand(order: SquadOrderType, source: SquadCommandSource): void;
  getHitscanTargets(): HitscanTarget[];
  onWeaponDestructibleHit(colliderId: string, damage: number): void;
}

export class GameEngineActionRouter {
  private c4KeyPriming = false;

  constructor(private readonly deps: GameEngineActionRouterDeps) {}

  reset(): void {
    this.c4KeyPriming = false;
  }

  routeSampleInput(): void {
    const { input, player, vehicles, explosives } = this.deps;
    const missionDirector = this.deps.getMissionDirector();
    if (!this.deps.isScreenPlaying() || !this.deps.getActiveMission() || !missionDirector) return;

    if (input.wasActionPressed('interact')) {
      const handledInteract = this.deps.tryContextualInteract();
      if (!handledInteract) {
        vehicles.togglePlayerVehicle(player, this.deps.collisionWorld);
        input.clearVirtualVehicleInputs();
      }
    }

    const inVehicle = vehicles.getPlayerVehicle() !== null;
    if (inVehicle && input.wasActionPressed('vehicleCamera')) {
      const nextCam = vehicles.cycleCameraMode();
      this.deps.audio.play2D('ui_click', 3, 0.35);
      missionDirector.showAlert(`CAMERA: ${VEHICLE_CAMERA_MODE_LABELS[nextCam]}`, 1.4);
    }

    const sandboxAuthorized = this.deps.isSandboxAuthorized();
    const requisition = this.deps.getRequisitionPoints();
    const entityScope = this.deps.getEntityScope();
    const alert = (message: string, durationSec?: number) =>
      this.deps.showAlert(message, durationSec);

    const c4Held = !inVehicle && input.isActionHeld('c4');
    const shiftHeldForC4 = input.isKeyHeld('ShiftLeft') || input.isKeyHeld('ShiftRight');
    if (!inVehicle && input.wasActionPressed('c4Detonate')) {
      this.c4KeyPriming = false;
      explosives.setC4Priming(false);
      explosives.handleC4Action(
        this.deps.camera,
        this.deps.collisionWorld,
        vehicles,
        entityScope,
        true,
        alert
      );
    } else if (!inVehicle && shiftHeldForC4 && input.wasActionPressed('c4')) {
      this.c4KeyPriming = false;
      explosives.setC4Priming(false);
      explosives.handleC4Action(
        this.deps.camera,
        this.deps.collisionWorld,
        vehicles,
        entityScope,
        true,
        alert
      );
    } else if (c4Held && !shiftHeldForC4) {
      this.c4KeyPriming = true;
      explosives.setC4Priming(true);
    } else if (this.c4KeyPriming) {
      this.c4KeyPriming = false;
      explosives.setC4Priming(false);
      if (!inVehicle) {
        explosives.handleC4Action(
          this.deps.camera,
          this.deps.collisionWorld,
          vehicles,
          entityScope,
          false,
          alert
        );
      }
    } else if (!inVehicle && input.wasActionPressed('c4')) {
      explosives.handleC4Action(
        this.deps.camera,
        this.deps.collisionWorld,
        vehicles,
        entityScope,
        false,
        alert
      );
    }

    if (input.wasActionPressed('cycleBomb')) {
      const nextId = explosives.cycleBombType();
      const prof = EXPLOSIVE_BY_ID[nextId];
      missionDirector.showAlert(
        `ORDNANCE SELECTED: ${prof.shortName} (${prof.requisitionCost} REQ)`,
        2.0
      );
    } else if (input.wasActionPressed('bombStrike')) {
      const shiftHeld = input.isKeyHeld('ShiftLeft') || input.isKeyHeld('ShiftRight');
      if (shiftHeld) {
        const nextId = explosives.cycleBombType();
        const prof = EXPLOSIVE_BY_ID[nextId];
        missionDirector.showAlert(
          `ORDNANCE SELECTED: ${prof.shortName} (${prof.requisitionCost} REQ)`,
          2.0
        );
      } else {
        explosives.callBombStrike(
          this.deps.camera,
          this.deps.collisionWorld,
          (cost) => this.deps.spendRequisition(cost),
          sandboxAuthorized,
          entityScope,
          alert
        );
      }
    }

    if (input.wasActionPressed('strategicNuke')) {
      explosives.requestStrategicNuke(
        this.deps.camera,
        this.deps.collisionWorld,
        requisition,
        sandboxAuthorized,
        alert
      );
    }
    if (input.wasActionPressed('confirmNuke')) {
      explosives.confirmStrategicNuke(
        (cost) => this.deps.spendRequisition(cost),
        sandboxAuthorized,
        entityScope,
        alert
      );
    }
    if (input.wasActionPressed('cancelNuke')) {
      explosives.cancelStrategicNuke();
    }

    if (
      this.deps.getDeploymentMode() === 'solo' &&
      this.deps.isDowned() &&
      input.wasActionPressed('interact')
    ) {
      this.deps.triggerSoloRecovery();
    }

    if (this.deps.getDeploymentMode() === 'fireteam') {
      const devActive = this.deps.isDeveloperMode();
      if (input.wasActionPressed('squadOrderFollow')) {
        this.deps.issueSquadCommand('REGROUP', 'desktop_quick_key');
      } else if (input.wasActionPressed('squadOrderHold')) {
        this.deps.issueSquadCommand('MOVE', 'desktop_quick_key');
      } else if (!devActive && input.wasActionPressed('squadOrderAssault')) {
        this.deps.issueSquadCommand('ATTACK_TARGET', 'desktop_quick_key');
      } else if (!devActive && input.wasActionPressed('squadOrderRegroup')) {
        this.deps.issueSquadCommand('FLANK', 'desktop_quick_key');
      }
    }
  }

  selectWeapon(weaponId: WeaponId): void {
    this.deps.weapons.selectWeapon(weaponId);
  }

  requestReload(): void {
    this.deps.weapons.requestReload();
  }

  setAds(active: boolean): void {
    this.deps.weapons.isAds = active;
  }

  fireOnce(): void {
    this.deps.weapons.fireOnce(
      this.deps.player,
      this.deps.camera,
      this.deps.collisionWorld,
      this.deps.getHitscanTargets(),
      this.deps.onWeaponDestructibleHit
    );
  }
}
