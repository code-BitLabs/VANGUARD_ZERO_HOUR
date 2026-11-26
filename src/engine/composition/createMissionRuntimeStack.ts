import type { AudioManager } from '@/src/audio/AudioManager';
import type { GameEngineDebriefCoordinator } from '@/src/engine/adapters/GameEngineDebriefCoordinator';
import { GameEngineDebriefCoordinator as DebriefCoordinator } from '@/src/engine/adapters/GameEngineDebriefCoordinator';
import type { GameEngineSettingsCoordinator } from '@/src/engine/adapters/GameEngineSettingsCoordinator';
import { GameEngineSettingsCoordinator as SettingsCoordinator } from '@/src/engine/adapters/GameEngineSettingsCoordinator';
import type { GameContextualInteractionService } from '@/src/engine/interaction/GameContextualInteractionService';
import { GameContextualInteractionService as ContextualInteractionService } from '@/src/engine/interaction/GameContextualInteractionService';
import type { GameEngineSustainmentService } from '@/src/engine/sustainment/GameEngineSustainmentService';
import { GameEngineSustainmentService as SustainmentService } from '@/src/engine/sustainment/GameEngineSustainmentService';
import type { GraphicsAdaptiveCoordinator } from '@/src/engine/adapters/GraphicsAdaptiveCoordinator';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { GameLoop } from '@/src/engine/GameLoop';
import type { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import type { EncounterDirector } from '@/src/gameplay/missions/EncounterDirector';
import type { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import type { PlaytestExperienceTracker } from '@/src/gameplay/diagnostics/PlaytestTelemetrySummary';
import type { SoloEncounterDirector } from '@/src/gameplay/missions/SoloEncounterDirector';
import type { EngineRenderer } from '@/src/rendering/Renderer';
import type { ResourceManager } from '@/src/core/ResourceManager';
import type { SpatialAcousticEngine } from '@/src/audio/SpatialAcousticEngine';
import type { VFXPool } from '@/src/effects/VFXPool';
import type { BuiltWorldData } from '@/src/world/MapBuilderAsync';
import type { CombinedModifierEffects, ReplayModifierId } from '@/src/data/challenges';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { MissionCheckpointSnapshot } from '@/src/gameplay/missions/MissionCheckpoint';
import type { MissionAttemptContext } from '@/src/gameplay/missions/MissionCheckpoint';
import type { MissionConfig } from '@/src/schemas/mission.schema';
import type { MissionResultPayload } from '@/src/schemas/campaign.schema';
import type { SimulationSystems } from './SimulationSystems';

export interface MissionRuntimeStack {
  sustainmentService: GameEngineSustainmentService;
  interactionService: GameContextualInteractionService;
  debriefCoordinator: GameEngineDebriefCoordinator;
  settingsCoordinator: GameEngineSettingsCoordinator;
}

/**
 * Everything the mission-scoped runtime services read from the engine host.
 *
 * These are ports, not a shared context object: the factory reads them once to build the services
 * and then drops the reference. Only the engine host implements them.
 */
export interface MissionRuntimeHost {
  systems: SimulationSystems;
  encounterDirector: EncounterDirector;
  vfx: VFXPool;
  audio: AudioManager;
  renderer: EngineRenderer;
  hudPublisher: HudSnapshotPublisher;
  soloDirector: SoloEncounterDirector;
  playtestTracker: PlaytestExperienceTracker;
  loop: GameLoop;
  input: InputManager;
  graphicsCoordinator: GraphicsAdaptiveCoordinator;
  spatialAcoustics: SpatialAcousticEngine;
  resources: ResourceManager;

  getActiveMission(): MissionConfig | null;
  getMissionDirector(): MissionDirector | null;
  getWorldData(): BuiltWorldData | null;
  getDeploymentMode(): DeploymentMode;
  getDifficulty(): Difficulty;
  getActiveModifierEffects(): CombinedModifierEffects;
  getActiveModifiers(): ReplayModifierId[];
  getActiveOperationRunId(): string;
  getWeaponKillsMap(): Record<string, number>;
  getAttemptContext(): MissionAttemptContext | null;
  getActiveCheckpointSnapshot(): MissionCheckpointSnapshot | null;

  isDownedActive(): boolean;
  setDownedActive(active: boolean): void;
  setDownedTimerSec(seconds: number): void;
  setPendingDefeatPayload(payload: MissionResultPayload | null): void;

  publishHudSnapshot(): void;
  sendMissionEndedLifecycle(): void;
  releasePointerLock(): void;
  requestPointerLock(): void;
  pauseMission(): void;
  /** Forwarded to `SimulationWorld.setBaseFov`; the simulation owns the camera FOV. */
  setBaseFov(fov: number): void;
}

/**
 * Builds the mission-scoped application services: sustainment, contextual interaction, debrief and
 * settings application. These coordinate a mission workflow; they are not engine infrastructure, so
 * they are assembled as a stack with an explicit host contract instead of inside the engine facade.
 */
export function createMissionRuntimeStack(host: MissionRuntimeHost): MissionRuntimeStack {
  const sustainmentService = new SustainmentService({
    player: host.systems.player,
    weapons: host.systems.weapons,
    explosives: host.systems.explosives,
    vehicles: host.systems.vehicles,
    telemetry: host.systems.telemetry,
    audio: host.audio,
    renderer: host.renderer,
    hudPublisher: host.hudPublisher,
    coordinator: host.systems.coordinator,
    soloDirector: host.soloDirector,
    getActiveMission: host.getActiveMission,
    getDeploymentMode: host.getDeploymentMode,
    getDifficulty: host.getDifficulty,
    getActiveModifierEffects: host.getActiveModifierEffects,
    isDownedActive: host.isDownedActive,
    setDownedActive: host.setDownedActive,
    setDownedTimerSec: host.setDownedTimerSec,
    getMissionDirector: host.getMissionDirector,
    onStateChanged: host.publishHudSnapshot,
  });

  const interactionService = new ContextualInteractionService({
    getWorldData: host.getWorldData,
    getMissionDirector: host.getMissionDirector,
    getActiveMission: host.getActiveMission,
    sustainment: host.systems.sustainment,
    sustainmentService,
    player: host.systems.player,
    weapons: host.systems.weapons,
    vehicles: host.systems.vehicles,
    destruction: host.systems.destruction,
    combatDamage: host.systems.combatDamage,
    vfx: host.vfx,
    audio: host.audio,
    cargoLiftManager: host.systems.cargoLifts,
    collisionWorld: host.systems.collisionWorld,
  });

  const debriefCoordinator = new DebriefCoordinator({
    getActiveMission: host.getActiveMission,
    getMissionDirector: host.getMissionDirector,
    getAttemptContext: host.getAttemptContext,
    getDeploymentMode: host.getDeploymentMode,
    getActiveOperationRunId: host.getActiveOperationRunId,
    getWeaponKillsMap: host.getWeaponKillsMap,
    getActiveModifiers: host.getActiveModifiers,
    getActiveModifierEffects: host.getActiveModifierEffects,
    getActiveCheckpointSnapshot: host.getActiveCheckpointSnapshot,
    setDownedActive: host.setDownedActive,
    setDownedTimerSec: host.setDownedTimerSec,
    setPendingDefeatPayload: host.setPendingDefeatPayload,
    telemetry: host.systems.telemetry,
    weapons: host.systems.weapons,
    encounterDirector: host.encounterDirector,
    friendlySquad: host.systems.friendlySquad,
    playtestTracker: host.playtestTracker,
    audio: host.audio,
    loop: host.loop,
    input: host.input,
    hudPublisher: host.hudPublisher,
    coordinator: host.systems.coordinator,
    onMissionEndedLifecycle: host.sendMissionEndedLifecycle,
  });

  const settingsCoordinator = new SettingsCoordinator({
    input: host.input,
    graphicsCoordinator: host.graphicsCoordinator,
    audio: host.audio,
    spatialAcoustics: host.spatialAcoustics,
    loop: host.loop,
    resourceManager: host.resources,
    releasePointerLockForDebug: host.releasePointerLock,
    requestPointerLock: host.requestPointerLock,
    pauseMission: host.pauseMission,
    onFovChanged: host.setBaseFov,
  });
  settingsCoordinator.bindReactiveSettings();

  return { sustainmentService, interactionService, debriefCoordinator, settingsCoordinator };
}
