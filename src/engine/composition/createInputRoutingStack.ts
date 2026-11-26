import type * as THREE from 'three';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { ResourceScope } from '@/src/core/ResourceManager';
import type { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import type { SoloEncounterDirector } from '@/src/gameplay/missions/SoloEncounterDirector';
import type { SquadDialogueDirector } from '@/src/gameplay/squad/SquadDialogueDirector';
import type { HitscanTarget } from '@/src/gameplay/weapons/WeaponSystem';
import type { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import type { PlaytestExperienceTracker } from '@/src/gameplay/diagnostics/PlaytestTelemetrySummary';
import type { PlayerDownedCoordinator } from '@/src/engine/lifecycle/PlayerDownedCoordinator';
import { PlayerDownedCoordinator as DownedCoordinator } from '@/src/engine/lifecycle/PlayerDownedCoordinator';
import type { GameEngineActionRouter } from '@/src/engine/input/GameEngineActionRouter';
import { GameEngineActionRouter as ActionRouter } from '@/src/engine/input/GameEngineActionRouter';
import type { CombinedModifierEffects } from '@/src/data/challenges';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { MissionCheckpointSnapshot } from '@/src/gameplay/missions/MissionCheckpoint';
import type { MissionConfig } from '@/src/schemas/mission.schema';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { SquadCommandSource, SquadOrderType } from '@/src/gameplay/squad/SquadIntentRouter';
import type { SimulationSystems } from './SimulationSystems';

export interface InputRoutingStack {
  actionRouter: GameEngineActionRouter;
  downedCoordinator: PlayerDownedCoordinator;
}

export interface InputRoutingDeps {
  systems: SimulationSystems;
  input: InputManager;
  audio: AudioManager;
  camera: THREE.PerspectiveCamera;
  playtestTracker: PlaytestExperienceTracker;
  squadDialogue: SquadDialogueDirector;
  soloDirector: SoloEncounterDirector;
  hudPublisher: HudSnapshotPublisher;

  isScreenPlaying(): boolean;
  getMissionDirector(): MissionDirector | null;
  getActiveMission(): MissionConfig | null;
  getDeploymentMode(): DeploymentMode;
  getEntityScope(): ResourceScope | null;
  isDeveloperMode(): boolean;
  isSandboxAuthorized(): boolean;
  getRequisitionPoints(): number;
  spendRequisition(cost: number): boolean;
  triggerSoloRecovery(): boolean;
  tryContextualInteract(): boolean;
  showAlert(message: string, durationSec?: number): void;
  issueSquadCommand(order: SquadOrderType, source: SquadCommandSource): void;
  getHitscanTargets(): HitscanTarget[];
  onWeaponDestructibleHit(colliderId: string, damage: number): void;

  releasePointerLock(): void;
  getModifierEffects(): CombinedModifierEffects;
  getCheckpointSnapshot(): MissionCheckpointSnapshot | null;
  onDefeated(): void;
}

/**
 * Builds player command routing and the downed/death lifecycle.
 *
 * Both are input-driven state machines: one turns raw actions into commands, the other owns the
 * player's defeat window. They are constructed together because the router reads the downed state
 * to decide whether interact means self-recovery.
 */
export function createInputRoutingStack(deps: InputRoutingDeps): InputRoutingStack {
  const downedCoordinator = new DownedCoordinator({
    player: deps.systems.player,
    camera: deps.camera,
    hudPublisher: deps.hudPublisher,
    telemetry: deps.systems.telemetry,
    playtestTracker: deps.playtestTracker,
    soloDirector: deps.soloDirector,
    input: deps.input,
    releasePointerLock: deps.releasePointerLock,
    getMissionDirector: deps.getMissionDirector,
    getDeploymentMode: deps.getDeploymentMode,
    getModifierEffects: deps.getModifierEffects,
    getCheckpointSnapshot: deps.getCheckpointSnapshot,
    onDefeated: deps.onDefeated,
  });

  const actionRouter = new ActionRouter({
    input: deps.input,
    player: deps.systems.player,
    vehicles: deps.systems.vehicles,
    weapons: deps.systems.weapons,
    explosives: deps.systems.explosives,
    audio: deps.audio,
    camera: deps.camera,
    collisionWorld: deps.systems.collisionWorld,
    isScreenPlaying: deps.isScreenPlaying,
    getMissionDirector: deps.getMissionDirector,
    getActiveMission: deps.getActiveMission,
    getDeploymentMode: deps.getDeploymentMode,
    getEntityScope: deps.getEntityScope,
    isDeveloperMode: deps.isDeveloperMode,
    isSandboxAuthorized: deps.isSandboxAuthorized,
    getRequisitionPoints: deps.getRequisitionPoints,
    spendRequisition: deps.spendRequisition,
    isDowned: () => downedCoordinator.isDowned,
    triggerSoloRecovery: deps.triggerSoloRecovery,
    tryContextualInteract: deps.tryContextualInteract,
    showAlert: deps.showAlert,
    issueSquadCommand: deps.issueSquadCommand,
    getHitscanTargets: deps.getHitscanTargets,
    onWeaponDestructibleHit: deps.onWeaponDestructibleHit,
    enemies: deps.systems.enemies,
    friendlySquad: deps.systems.friendlySquad,
    telemetry: deps.systems.telemetry,
    playtestTracker: deps.playtestTracker,
    squadDialogue: deps.squadDialogue,
  });

  return { actionRouter, downedCoordinator };
}
