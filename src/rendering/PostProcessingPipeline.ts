import * as THREE from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import type { Pass } from 'postprocessing';
import type { ResolvedAntiAliasingConfig } from './AntiAliasingPolicy';
import { ignoreSafely } from '@/src/core/safeIgnore';

const BASE_VIGNETTE_DARKNESS = 0.42;
const BASE_VIGNETTE_OFFSET = 0.35;

/**
 * Owns the WebGL post-processing graph: composer, world/viewmodel passes,
 * bloom, SMAA, single-pass ACES tone mapping, and the suppression vignette.
 *
 * AA *policy* (mode selection, fallback decisions, governor downgrades) stays in
 * `EngineRenderer`; this class owns only pass construction, sizing, rendering and disposal.
 */
export class PostProcessingPipeline {
  private composer: EffectComposer | null = null;
  private worldRenderPass: RenderPass | null = null;
  private viewModelRenderPass: RenderPass | null = null;
  private bloomPass: EffectPass | null = null;
  private smaaPass: EffectPass | null = null;
  private vignettePass: EffectPass | null = null;
  private bloomEffect: BloomEffect | null = null;
  private smaaEffect: SMAAEffect | null = null;
  private vignetteEffect: VignetteEffect | null = null;
  private toneMappingEffect: ToneMappingEffect | null = null;
  private msaaSupported = true;
  private suppressionLevel = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly viewModelScene: THREE.Scene,
    private readonly viewModelCamera: THREE.PerspectiveCamera
  ) {}

  public get isActive(): boolean {
    return Boolean(this.composer && this.vignettePass);
  }

  public get isMsaaSupported(): boolean {
    return this.msaaSupported;
  }

  /** Read-only pass graph for diagnostics; never mutate from engine or gameplay code. */
  public getPasses(): readonly Pass[] {
    return this.composer ? this.composer.passes : [];
  }

  public build(
    requestedConfig: ResolvedAntiAliasingConfig,
    width: number,
    height: number,
    bloomEnabled: boolean
  ): ResolvedAntiAliasingConfig {
    this.dispose();
    let config = requestedConfig;
    let composer: EffectComposer;
    try {
      composer = new EffectComposer(this.renderer, {
        frameBufferType: THREE.HalfFloatType,
        multisampling: config.multisampling,
      });
    } catch {
      // Safe driver fallback if HalfFloat + MSAA FBO fails on a constrained WebGL2 driver
      this.msaaSupported = false;
      config = {
        activeMode: config.activeMode === 'off' ? 'off' : 'smaa',
        multisampling: 0,
        useSmaa: config.activeMode !== 'off',
        reason: 'msaa_fbo_init_failed_fallback_smaa',
      };
      composer = new EffectComposer(this.renderer, {
        frameBufferType: THREE.HalfFloatType,
        multisampling: 0,
      });
    }

    // World pass renders linear HDR scene into multisampled offscreen inputBuffer (no renderer tone mapping).
    const renderPass = new RenderPass(this.scene, this.camera);
    const bloom = new BloomEffect({
      intensity: 0.36,
      luminanceThreshold: 1.08,
      luminanceSmoothing: 0.28,
      mipmapBlur: true,
    });
    const vignette = new VignetteEffect({
      eskil: false,
      offset: BASE_VIGNETTE_OFFSET,
      darkness: BASE_VIGNETTE_DARKNESS,
    });
    const toneMapping = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    });

    const bloomPass = new EffectPass(this.camera, bloom);
    bloomPass.enabled = bloomEnabled;

    // ViewModel pass runs AFTER world Bloom (so optics/rails never bloom-wash) and BEFORE ToneMapping/SMAA.
    // Clears depth ONLY inside the composer's multisampled inputBuffer so the weapon inherits full MSAA/SMAA,
    // never clips into world walls, and receives single-pass ACES Filmic tone mapping alongside the world.
    const viewModelPass = new RenderPass(this.viewModelScene, this.viewModelCamera);
    viewModelPass.clearPass.setClearFlags(false, true, false);
    viewModelPass.clearPass.enabled = true;
    viewModelPass.ignoreBackground = true;
    viewModelPass.skipShadowMapUpdate = true;
    viewModelPass.needsSwap = false;
    viewModelPass.enabled = true;

    const vignettePass = new EffectPass(this.camera, vignette, toneMapping);
    vignettePass.enabled = true;

    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(viewModelPass);
    composer.addPass(vignettePass);

    let smaaEffect: SMAAEffect | null = null;
    let smaaPass: EffectPass | null = null;
    if (config.useSmaa) {
      try {
        smaaEffect = new SMAAEffect({ preset: SMAAPreset.MEDIUM });
        smaaPass = new EffectPass(this.camera, smaaEffect);
        smaaPass.enabled = true;
        composer.addPass(smaaPass);
      } catch {
        smaaEffect = null;
        smaaPass = null;
      }
    }

    composer.setSize(width, height);
    // ToneMappingEffect applies ACES_FILMIC once in vignettePass; Three.js still uploads toneMappingExposure.
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.composer = composer;
    this.worldRenderPass = renderPass;
    this.viewModelRenderPass = viewModelPass;
    this.bloomEffect = bloom;
    this.smaaEffect = smaaEffect;
    this.vignetteEffect = vignette;
    this.toneMappingEffect = toneMapping;
    this.bloomPass = bloomPass;
    this.smaaPass = smaaPass;
    this.vignettePass = vignettePass;
    this.applyVignette();
    return config;
  }

  public dispose(): void {
    try {
      this.worldRenderPass?.dispose();
      this.viewModelRenderPass?.dispose();
      this.bloomPass?.dispose();
      this.smaaPass?.dispose();
      this.vignettePass?.dispose();
      this.bloomEffect?.dispose();
      this.smaaEffect?.dispose();
      this.vignetteEffect?.dispose();
      this.toneMappingEffect?.dispose();
      this.composer?.dispose();
    } catch (error) {
      // Teardown continues past a pass that cannot release its targets on a lost context.
      ignoreSafely('post:dispose', error);
    }
    this.worldRenderPass = null;
    this.viewModelRenderPass = null;
    this.bloomPass = null;
    this.smaaPass = null;
    this.vignettePass = null;
    this.bloomEffect = null;
    this.smaaEffect = null;
    this.vignetteEffect = null;
    this.toneMappingEffect = null;
    this.composer = null;
    // Direct fallback rendering owns ACESFilmicToneMapping when EffectComposer is not active
    try {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    } catch (error) {
      // The renderer may already be destroyed; the direct-render path cannot be reconfigured then.
      ignoreSafely('post:restore-tonemapping', error);
    }
  }

  public setSize(width: number, height: number): void {
    this.composer?.setSize(width, height);
  }

  public setBloomEnabled(enabled: boolean): void {
    if (this.bloomPass) {
      this.bloomPass.enabled = enabled;
    }
    if (this.bloomEffect) {
      this.bloomEffect.blendMode.opacity.value = enabled ? 1 : 0;
    }
    if (this.vignettePass) {
      this.vignettePass.enabled = true;
    }
  }

  public setSuppressionVignette(level: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0));
    if (Math.abs(clamped - this.suppressionLevel) < 0.005) return;
    this.suppressionLevel = clamped;
    this.applyVignette();
  }

  public render(viewModelEnabled: boolean): void {
    if (!this.composer || !this.vignettePass) return;
    // ViewModel renders inside EffectComposer (after Bloom, before ToneMapping/SMAA) so it inherits full AA and single-pass ACES tone mapping.
    if (this.viewModelRenderPass) {
      this.viewModelRenderPass.enabled = viewModelEnabled;
    }
    this.composer.render();
  }

  public getState(): {
    composerActive: boolean;
    bloomPassEnabled: boolean;
    vignetteEnabled: boolean;
    toneMappingEnabled: boolean;
    smaaEnabled: boolean;
    viewModelInComposer: boolean;
    singlePassToneMapping: boolean;
  } {
    const composerActive = this.isActive;
    return {
      composerActive,
      bloomPassEnabled: Boolean(this.bloomPass?.enabled),
      vignetteEnabled: Boolean(this.vignettePass?.enabled && this.vignetteEffect),
      toneMappingEnabled: Boolean(this.vignettePass?.enabled && this.toneMappingEffect),
      smaaEnabled: Boolean(this.smaaPass?.enabled && this.smaaEffect),
      viewModelInComposer: composerActive && Boolean(this.viewModelRenderPass),
      singlePassToneMapping: composerActive
        ? this.renderer.toneMapping === THREE.NoToneMapping && Boolean(this.toneMappingEffect)
        : this.renderer.toneMapping === THREE.ACESFilmicToneMapping,
    };
  }

  private applyVignette(): void {
    if (!this.vignetteEffect) return;
    this.vignetteEffect.darkness = BASE_VIGNETTE_DARKNESS + this.suppressionLevel * 0.24;
    this.vignetteEffect.offset = Math.max(
      0.24,
      BASE_VIGNETTE_OFFSET - this.suppressionLevel * 0.09
    );
  }
}
