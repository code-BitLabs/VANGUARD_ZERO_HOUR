import type { AssetManager } from '@/src/core/AssetManager';
import type { ResourceManager } from '@/src/core/ResourceManager';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';
import type { SurfaceDecalManager } from '@/src/effects/SurfaceDecalManager';
import type { VFXPool } from '@/src/effects/VFXPool';
import type { PbrMaterialLibrary } from '@/src/core/resources/PbrMaterialLibrary';
import type { SpatialAcousticEngine } from '@/src/audio/SpatialAcousticEngine';
import type { EngineRenderer } from '@/src/rendering/Renderer';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { PerformanceGovernor } from '@/src/engine/telemetry/PerformanceGovernor';
import type { PerformanceMonitor } from '@/src/engine/telemetry/PerformanceMonitor';
import type { GraphicsAdaptiveCoordinator } from '@/src/engine/adapters/GraphicsAdaptiveCoordinator';
import { GraphicsAdaptiveCoordinator as AdaptiveCoordinator } from '@/src/engine/adapters/GraphicsAdaptiveCoordinator';
import type { DebugTelemetryPublisher } from '@/src/engine/adapters/DebugTelemetryPublisher';
import { DebugTelemetryPublisher as TelemetryPublisher } from '@/src/engine/adapters/DebugTelemetryPublisher';
import type { MissionLifecycleLoader } from '@/src/engine/lifecycle/MissionLifecycleLoader';
import { MissionLifecycleLoader as LifecycleLoader } from '@/src/engine/lifecycle/MissionLifecycleLoader';
import type { CombatDebugRenderer } from '@/src/engine/telemetry/CombatDebugRenderer';
import type { DiagnosticRulesEngine } from '@/src/gameplay/diagnostics/DiagnosticRulesEngine';
import type { WorldChunkManager } from '@/src/world/WorldChunkManager';
import type { SceneLights } from '@/src/world/LightingRig';
import type { GraphicsSettings } from '@/src/schemas/settings.schema';
import type { AssetLoadProgress } from '@/src/schemas/asset.schema';
import { GameLoop } from '@/src/engine/GameLoop';
import type { ContextLossCoordinator } from '@/src/engine/composition/ContextLossCoordinator';
import type { SimulationSystems } from './SimulationSystems';

export interface FrameCallbacks {
  sampleInput(): void;
  fixedStep(fixedDt: number): void;
  scheduleAI(fixedDt: number): void;
  endSubsteps(): void;
  updateAnimationAndVfx(dt: number): void;
  updateAudio(): void;
  render(dt: number, alpha: number): void;
  publishUiSnapshot(): void;
  onFrameMeasured(frameMs: number, rawDt: number): void;
}

export interface FrameStackDeps {
  callbacks: FrameCallbacks;
  systems: SimulationSystems;
  renderer: EngineRenderer;
  resources: ResourceManager;
  assetManager: AssetManager;
  governor: PerformanceGovernor;
  pbrLibrary: PbrMaterialLibrary;
  spatialAcoustics: SpatialAcousticEngine;
  battlefieldVfx: BattlefieldVfxSystem;
  surfaceDecals: SurfaceDecalManager;
  vfx: VFXPool;
  debugRenderer: CombatDebugRenderer;
  monitor: PerformanceMonitor;
  rulesEngine: DiagnosticRulesEngine;
  chunkManager: WorldChunkManager;
  input: InputManager;
  audio: AudioManager;
  contextLoss: ContextLossCoordinator;
  getGraphics(): GraphicsSettings;
  ui: {
    readonly screen: string;
    setContextLost(lost: boolean): void;
  };
  markTexturesNeedUpdate(): void;
  getLights(): SceneLights | null;
  setLoadProgress(progress: AssetLoadProgress): void;
}

export interface FrameStack {
  loop: GameLoop;
  graphicsCoordinator: GraphicsAdaptiveCoordinator;
  telemetryPublisher: DebugTelemetryPublisher;
  missionLoader: MissionLifecycleLoader;
}

/**
 * Builds the frame/pacing stack and everything that must exist per-frame.
 *
 * The loop is created here and immediately bound to the context-loss coordinator, so there is no
 * window in which a restored context could touch an unbound loop. Pacing, adaptive graphics and the
 * debug telemetry publisher are grouped because they all take the loop as their clock.
 */
export function createFrameStack(deps: FrameStackDeps): FrameStack {
  const { systems } = deps;
  const loop = new GameLoop(deps.callbacks);

  deps.contextLoss.bind({
    loop,
    input: deps.input,
    audio: deps.audio,
    ui: deps.ui,
    markTexturesNeedUpdate: deps.markTexturesNeedUpdate,
  });

  const graphicsCoordinator = new AdaptiveCoordinator({
    renderer: deps.renderer,
    governor: deps.governor,
    assetManager: deps.assetManager,
    battlefieldVfx: deps.battlefieldVfx,
    surfaceDecals: deps.surfaceDecals,
    vfx: deps.vfx,
    loop,
    getLights: deps.getLights,
  });
  graphicsCoordinator.initializeInitialProfile();

  loop.setFpsCap(deps.getGraphics().fpsCap);
  loop.setSoftwareGlPacing(deps.renderer.isSoftwareGl);
  if (deps.renderer.isSoftwareGl) {
    loop.setSoftwareGlSyncContext(deps.renderer.renderer.getContext());
  }

  const telemetryPublisher = new TelemetryPublisher({
    renderer: deps.renderer,
    resourceManager: deps.resources,
    monitor: deps.monitor,
    telemetry: systems.telemetry,
    rulesEngine: deps.rulesEngine,
    coordinator: systems.coordinator,
    debugRenderer: deps.debugRenderer,
    collisionWorld: systems.collisionWorld,
    player: systems.player,
    weapons: systems.weapons,
    enemies: systems.enemies,
    vehicles: systems.vehicles,
    airCombat: systems.airCombat,
    projectiles: systems.projectiles,
    explosives: systems.explosives,
    vfx: deps.vfx,
    audio: deps.audio,
  });

  const missionLoader = new LifecycleLoader({
    renderer: deps.renderer,
    assetManager: deps.assetManager,
    resourceManager: deps.resources,
    collisionWorld: systems.collisionWorld,
    chunkManager: deps.chunkManager,
    destruction: systems.destruction,
    vehicles: systems.vehicles,
    pbrLibrary: deps.pbrLibrary,
    surfaceDecals: deps.surfaceDecals,
    battlefieldVfx: deps.battlefieldVfx,
    spatialAcoustics: deps.spatialAcoustics,
    governor: deps.governor,
    setLoadProgress: deps.setLoadProgress,
    getGraphicsSettings: deps.getGraphics,
  });

  return { loop, graphicsCoordinator, telemetryPublisher, missionLoader };
}
