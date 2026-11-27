import * as THREE from 'three';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { PlayerController } from '@/src/gameplay/player/PlayerController';
import type { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import type { WeaponSystem, HitscanTarget } from '@/src/gameplay/weapons/WeaponSystem';
import type { ExplosiveManager } from '@/src/gameplay/combat/ExplosiveManager';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import type { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import type { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import type { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import type { SquadDialogueDirector, DialogueTriggerInput } from '@/src/gameplay/squad/SquadDialogueDirector';
import type { SquadIntentValidationContext } from '@/src/gameplay/squad/SquadIntentRouter';
import { PHYSICS_MASKS } from '@/src/physics/contracts/PhysicsLayers';
import type { ResourceScope } from '@/src/core/ResourceManager';
import type { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import type { MissionConfig } from '@/src/schemas/mission.schema';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { SquadCommandSource, SquadOrderType } from '@/src/schemas/events.schema';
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
  enemies: EnemyManager;
  friendlySquad: FriendlySquadManager;
  telemetry: CombatTelemetryRecorder;
  playtestTracker: { recordSquadCommand(order: SquadOrderType): void };
  squadDialogue: SquadDialogueDirector;
}

export class GameEngineActionRouter {
  private c4KeyPriming = false;
  private readonly squadForwardScratch = new THREE.Vector3();
  private readonly squadRayOriginScratch = new THREE.Vector3();
  private readonly squadRayDirScratch = new THREE.Vector3();
  private readonly squadValidationPlayerPos = { x: 0, y: 0, z: 0 };
  private readonly cachedSquadValidationCtx: SquadIntentValidationContext = {
    playerPos: this.squadValidationPlayerPos,
    isEnemyAlive: (id: string) => {
      const u = this.deps.enemies.getUnitById(id);
      return Boolean(u && u.alive);
    },
    getEnemyPos: (id: string) => {
      const u = this.deps.enemies.getUnitById(id);
      return u && u.alive ? { x: u.position.x, y: u.position.y, z: u.position.z } : null;
    },
    isVehicleBoardable: (id: string) => {
      const v = this.deps.vehicles.getVehicleById(id);
      return Boolean(
        v && v.alive && !v.hostile && v.passengerOccupantIds.length < v.maxPassengerSeats
      );
    },
    isVehicleBoardingTargetValid: (id: string) => {
      const v = this.deps.vehicles.getVehicleById(id);
      return Boolean(v && v.alive && !v.hostile);
    },
    getVehiclePos: (id: string) => {
      const v = this.deps.vehicles.getVehicleById(id);
      return v && v.alive ? { x: v.position.x, y: v.position.y, z: v.position.z } : null;
    },
  };

  constructor(private readonly deps: GameEngineActionRouterDeps) {}

  reset(): void {
    this.c4KeyPriming = false;
  }

  /**
   * Single authority for whether the player may perform a direct input-driven action.
   * While downed the only permitted inputs are solo self-recovery, pause/menu, and squad orders.
   */
  private canUsePlayerActions(): boolean {
    return this.deps.player.alive && !this.deps.isDowned();
  }

  routeSampleInput(): void {
    const { input, player, vehicles, explosives } = this.deps;
    const missionDirector = this.deps.getMissionDirector();
    if (!this.deps.isScreenPlaying() || !this.deps.getActiveMission() || !missionDirector) return;

    const playerActionsAllowed = this.canUsePlayerActions();

    if (input.wasActionPressed('interact') && playerActionsAllowed) {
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
    if (!playerActionsAllowed) {
      // Clear stale priming so a downed player cannot resume a plant on revive.
      this.c4KeyPriming = false;
      explosives.setC4Priming(false);
    } else if (!inVehicle && input.wasActionPressed('c4Detonate')) {
      this.c4KeyPriming = false;
      explosives.setC4Priming(false);
      explosives.handleC4Action(
        this.deps.camera,
        this.deps.collisionWorld,
        vehicles,
        entityScope,
        playerActionsAllowed,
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
        playerActionsAllowed,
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
          playerActionsAllowed,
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
        playerActionsAllowed,
        false,
        alert
      );
    }

    if (playerActionsAllowed && input.wasActionPressed('cycleBomb')) {
      const nextId = explosives.cycleBombType();
      const prof = EXPLOSIVE_BY_ID[nextId];
      missionDirector.showAlert(
        `ORDNANCE SELECTED: ${prof.shortName} (${prof.requisitionCost} REQ)`,
        2.0
      );
    } else if (playerActionsAllowed && input.wasActionPressed('bombStrike')) {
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
          playerActionsAllowed,
          alert
        );
      }
    }

    if (playerActionsAllowed && input.wasActionPressed('strategicNuke')) {
      explosives.requestStrategicNuke(
        this.deps.camera,
        this.deps.collisionWorld,
        requisition,
        sandboxAuthorized,
        playerActionsAllowed,
        alert
      );
    }
    if (playerActionsAllowed && input.wasActionPressed('confirmNuke')) {
      explosives.confirmStrategicNuke(
        (cost) => this.deps.spendRequisition(cost),
        sandboxAuthorized,
        entityScope,
        playerActionsAllowed,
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

  requestReload(): void {
    if (!this.canUsePlayerActions()) return;
    this.deps.weapons.requestReload();
  }

  setAds(active: boolean): void {
    if (!this.canUsePlayerActions()) {
      this.deps.weapons.isAds = false;
      return;
    }
    this.deps.weapons.isAds = active;
  }

  fireOnce(): void {
    if (!this.canUsePlayerActions()) return;
    this.deps.weapons.fireOnce(
      this.deps.player,
      this.deps.camera,
      this.deps.collisionWorld,
      this.deps.getHitscanTargets(),
      this.deps.onWeaponDestructibleHit
    );
  }

  issueSquadCommand(
    order: SquadOrderType,
    source: SquadCommandSource,
    operatorId?: string | null,
    explicitWorldPos?: { x: number; y: number; z: number } | null
  ): boolean {
    const { player, vehicles, enemies, friendlySquad, telemetry, collisionWorld } = this.deps;
    if (this.deps.getDeploymentMode() === 'solo') return false;
    if (!this.deps.getActiveMission() || !player.alive) return false;
    this.deps.camera.getWorldPosition(this.squadRayOriginScratch);
    this.deps.camera.getWorldDirection(this.squadRayDirScratch);

    let targetEnemyId: string | null = null;
    let targetVehicleId: string | null = null;
    let worldPoint = explicitWorldPos ?? null;

    if (!worldPoint) {
      let bestEnemyDot = 0.96;
      for (const u of enemies.getUnits()) {
        if (!u.alive) continue;
        const toE = this.squadForwardScratch.subVectors(u.position, this.squadRayOriginScratch);
        const dist = toE.length();
        if (dist > 95 || dist < 1) continue;
        const dot = toE.divideScalar(dist).dot(this.squadRayDirScratch);
        if (dot > bestEnemyDot) {
          bestEnemyDot = dot;
          targetEnemyId = u.id;
          worldPoint = { x: u.position.x, y: u.position.y, z: u.position.z };
        }
      }

      if (!targetEnemyId) {
        for (const v of vehicles.getVehicles()) {
          if (!v.alive || v.hostile) continue;
          const toV = this.squadForwardScratch.subVectors(v.position, this.squadRayOriginScratch);
          const dist = toV.length();
          if (dist > 45 || dist < 1) continue;
          const dot = toV.divideScalar(dist).dot(this.squadRayDirScratch);
          if (dot > 0.94) {
            targetVehicleId = v.id;
            worldPoint = { x: v.position.x, y: v.position.y, z: v.position.z };
            break;
          }
        }
      }

      if (!worldPoint) {
        const hit: RayHit = {
          hit: false,
          distance: 65,
          pointX: 0,
          pointY: 0,
          pointZ: 0,
          normalX: 0,
          normalY: 1,
          normalZ: 0,
          collider: null,
        };
        const didHit = collisionWorld.sweptSegmentTest(
          this.squadRayOriginScratch.x,
          this.squadRayOriginScratch.y,
          this.squadRayOriginScratch.z,
          this.squadRayDirScratch.x,
          this.squadRayDirScratch.y,
          this.squadRayDirScratch.z,
          65,
          PHYSICS_MASKS.BALLISTIC_RAY,
          hit
        );
        if (didHit && hit.hit) {
          worldPoint = { x: hit.pointX, y: hit.pointY, z: hit.pointZ };
        } else {
          const fallbackX = this.squadRayOriginScratch.x + this.squadRayDirScratch.x * 18;
          const fallbackZ = this.squadRayOriginScratch.z + this.squadRayDirScratch.z * 18;
          const fallbackY = collisionWorld.getGroundHeightAt(fallbackX, fallbackZ);
          worldPoint = { x: fallbackX, y: fallbackY, z: fallbackZ };
        }
      }
    }

    let resolvedOrder = order;
    if (source === 'mobile_context_ping') {
      if (targetEnemyId) resolvedOrder = 'ATTACK_TARGET';
      else if (targetVehicleId) resolvedOrder = 'BOARD_VEHICLE';
      else resolvedOrder = 'MOVE';
    } else if (order === 'BOARD_VEHICLE' && !targetVehicleId) {
      const nearestVeh = vehicles.getNearestFriendlyVehicle(player.position, 28);
      if (nearestVeh) targetVehicleId = nearestVeh.id;
    }

    this.squadValidationPlayerPos.x = player.position.x;
    this.squadValidationPlayerPos.y = player.position.y;
    this.squadValidationPlayerPos.z = player.position.z;

    const res = friendlySquad.issueCommand(
      {
        order: resolvedOrder,
        source,
        operatorId: operatorId ?? null,
        targetPos: worldPoint,
        targetEnemyId,
        targetVehicleId,
        issuedAtSec: telemetry.getElapsedSec(),
      },
      this.cachedSquadValidationCtx
    );

    const missionDirector = this.deps.getMissionDirector();
    if (res.accepted && res.intent) {
      this.deps.audio.play2D('squad_order_confirm', 6, 0.54, 0.02);
      this.deps.playtestTracker.recordSquadCommand(resolvedOrder);
      const respondingOp =
        (operatorId
          ? friendlySquad.getOperators().find((o) => o.id === operatorId && o.alive)
          : null) ?? friendlySquad.getOperators().find((o) => o.alive);
      if (respondingOp) {
        this.emitSquadDialogue({
          event: 'order_ack',
          nowSec: telemetry.getElapsedSec(),
          operatorId: respondingOp.id,
          callsign: respondingOp.record.callsign,
          role: respondingOp.role,
          order: resolvedOrder,
        });
      }
      missionDirector?.showSubtitle(`SQUAD: ${res.intent.label}`, 2.4);
      return true;
    }
    if (res.reason && source !== 'system_fallback') {
      missionDirector?.showAlert(res.reason, 1.8);
    }
    return false;
  }

  emitSquadDialogue(input: DialogueTriggerInput): void {
    const transmission = this.deps.squadDialogue.trigger(input);
    if (!transmission) return;
    this.deps.audio.playOperatorRadioVoice(
      {
        basePitchHz: transmission.voice.baseFreqHz,
        formantPitchHz: transmission.voice.secondFreqHz,
        cadenceMs: transmission.voice.cadenceMs,
        radioClickHz: transmission.voice.squelchToneHz,
      },
      transmission.priority
    );
  }
}
