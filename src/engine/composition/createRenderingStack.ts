import { AssetManager } from '@/src/core/AssetManager';
import type { ResourceManager } from '@/src/core/ResourceManager';
import { PbrMaterialLibrary } from '@/src/core/resources/PbrMaterialLibrary';
import { SpatialAcousticEngine } from '@/src/audio/SpatialAcousticEngine';
import type { AudioSettings, GraphicsSettings } from '@/src/schemas/settings.schema';
import { CombatDebugRenderer } from '@/src/engine/telemetry/CombatDebugRenderer';
import { PerformanceGovernor } from '@/src/engine/telemetry/PerformanceGovernor';
import { EngineRenderer } from '@/src/rendering/Renderer';
import type { PresentationResources } from '@/src/engine/contracts/PresentationResources';
import { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';
import { SurfaceDecalManager } from '@/src/effects/SurfaceDecalManager';
import { VFXPool } from '@/src/effects/VFXPool';

export interface RenderingStack extends PresentationResources {
  assetManager: AssetManager;
  renderer: EngineRenderer;
  governor: PerformanceGovernor;
  pbrLibrary: PbrMaterialLibrary;
  spatialAcoustics: SpatialAcousticEngine;
  debugRenderer: CombatDebugRenderer;
}

export interface RenderingStackInput {
  container: HTMLElement;
  resources: ResourceManager;
  graphics: Pick<GraphicsSettings, 'quality' | 'adaptiveGovernor' | 'decalBudget'>;
  audio: Pick<
    AudioSettings,
    'spatialAudioEnabled' | 'environmentalReverbEnabled' | 'dynamicRange'
  >;
  onContextLost: () => void;
  onContextRestored: () => void;
}

/**
 * Builds every engine-lifetime rendering, effects and acoustics resource.
 *
 * One construction policy per group: material libraries must register created materials with the
 * renderer for shadow casting, and every texture owner has to be reachable from the context-restore
 * fan-out. Keeping them together makes that ordering explicit instead of incidental.
 *
 * Construction order matches the original engine constructor exactly — resource registration order
 * is observable in `ResourceManager` snapshots.
 */
export function createRenderingStack(input: RenderingStackInput): RenderingStack {
  const { resources, graphics } = input;

  const pbrLibrary = new PbrMaterialLibrary(resources);
  const assetManager = new AssetManager(resources);
  const renderer = new EngineRenderer(
    input.container,
    resources,
    input.onContextLost,
    input.onContextRestored
  );
  assetManager.configureRenderer(renderer.renderer);
  assetManager.setOnMaterialCreated((mat) => renderer.registerMaterialForShadows(mat));
  pbrLibrary.setOnMaterialCreated((mat) => renderer.registerMaterialForShadows(mat));

  const battlefieldVfx = new BattlefieldVfxSystem(
    renderer.scene,
    renderer.isSoftwareGl,
    resources
  );
  const surfaceDecals = new SurfaceDecalManager(
    renderer.scene,
    graphics.decalBudget,
    85,
    resources
  );

  const spatialAcoustics = new SpatialAcousticEngine();
  spatialAcoustics.configure({
    spatialEnabled: input.audio.spatialAudioEnabled,
    reverbEnabled: input.audio.environmentalReverbEnabled,
    dynamicRange: input.audio.dynamicRange,
  });

  const governor = new PerformanceGovernor(graphics.quality, graphics.adaptiveGovernor);
  const debugRenderer = new CombatDebugRenderer(renderer.scene, resources);
  const vfx = new VFXPool(renderer.scene, resources, renderer.lightBudgetManager);

  return {
    assetManager,
    renderer,
    governor,
    pbrLibrary,
    spatialAcoustics,
    battlefieldVfx,
    surfaceDecals,
    debugRenderer,
    vfx,
  };
}
