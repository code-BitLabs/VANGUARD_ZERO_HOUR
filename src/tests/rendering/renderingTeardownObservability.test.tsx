import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { EngineRenderer } from '@/src/rendering/Renderer';
import { PostProcessingPipeline } from '@/src/rendering/PostProcessingPipeline';
import { ShadowCascadeController } from '@/src/rendering/ShadowCascadeController';
import { gatherGpuSignals } from '@/src/rendering/GpuCapabilityDetector';
import { ResourceManager } from '@/src/core/ResourceManager';
import { createMockWebGLRenderer } from '@/src/tests/harnesses/mocks';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

interface RendererInternals {
  gpuTimerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  pendingGpuQueries: WebGLQuery[];
}

interface PipelineInternals {
  composer: { dispose: () => void } | null;
}

interface CascadeInternals {
  csm: unknown;
}

function makeContainer(): HTMLElement {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { value: 1280 });
  Object.defineProperty(container, 'clientHeight', { value: 720 });
  return container;
}

function makeRenderer(): EngineRenderer {
  const mockRenderer = createMockWebGLRenderer();
  mockRenderer.compile = () => undefined;
  const renderer = new EngineRenderer(
    makeContainer(),
    new ResourceManager(),
    undefined,
    undefined,
    { customRenderer: mockRenderer, isSoftwareGl: false }
  );
  // The composer needs a real GL context; this test only cares about the engine's own teardown paths.
  vi.spyOn(renderer.postProcessing, 'render').mockImplementation(() => undefined);
  return renderer;
}

describe('rendering best-effort failure handling', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
  });

  it('gathers GPU signals from a probe that throws without losing the conservative defaults', () => {
    const hostileRenderer = {
      getContext: () => {
        throw new Error('context unavailable');
      },
    } as unknown as THREE.WebGLRenderer;

    const signals = gatherGpuSignals(hostileRenderer);

    expect(signals.webglVersion).toBe(0);
    expect(signals.maxTextureSize).toBe(4096);
    expect(getIgnoredFailureCount('gpu:capability-probe')).toBe(1);
  });

  it('does not count a healthy GPU probe', () => {
    gatherGpuSignals(createMockWebGLRenderer() as unknown as THREE.WebGLRenderer);

    expect(getIgnoredFailureCount('gpu:capability-probe')).toBe(0);
  });

  it('leaves a failed precompile counted instead of aborting scene registration', async () => {
    const renderer = makeRenderer();
    const mockRenderer = renderer.renderer as unknown as { compile?: () => void };
    mockRenderer.compile = () => {
      throw new Error('mock renderer cannot compile');
    };

    await expect(renderer.registerSceneShadowsAndPrecompileAsync()).resolves.toBeUndefined();

    expect(getIgnoredFailureCount('renderer:precompile')).toBe(1);
  });

  it('does not count a healthy precompile', async () => {
    const renderer = makeRenderer();

    await renderer.registerSceneShadowsAndPrecompileAsync();

    expect(getIgnoredFailureCount('renderer:precompile')).toBe(0);
  });

  it('presents the frame when endQuery fails on a driver quirk', () => {
    const renderer = makeRenderer();
    const gl = renderer.renderer.getContext() as unknown as WebGL2RenderingContext;
    const scopedGl = gl as unknown as Record<string, unknown>;
    scopedGl.createQuery = () => ({}) as WebGLQuery;
    scopedGl.beginQuery = () => undefined;
    scopedGl.endQuery = () => {
      throw new Error('driver quirk');
    };
    const internals = renderer as unknown as RendererInternals;
    internals.gpuTimerExt = { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 };

    expect(() => renderer.renderFrame(false)).not.toThrow();

    expect(getIgnoredFailureCount('renderer:gpu-end-query')).toBe(1);
    expect(internals.pendingGpuQueries).toEqual([]);
  });

  it('disposes the renderer when deleting pending GPU queries throws', () => {
    const renderer = makeRenderer();
    const gl = renderer.renderer.getContext() as unknown as WebGL2RenderingContext;
    (gl as unknown as Record<string, unknown>).deleteQuery = () => {
      throw new Error('lost context');
    };
    const internals = renderer as unknown as RendererInternals;
    internals.pendingGpuQueries.push({} as WebGLQuery);

    expect(() => renderer.dispose()).not.toThrow();

    expect(getIgnoredFailureCount('renderer:gpu-delete-queries')).toBe(1);
    expect(internals.pendingGpuQueries).toEqual([]);
  });

  it('continues post-processing teardown when a pass dispose throws', () => {
    const pipeline = new PostProcessingPipeline(
      createMockWebGLRenderer() as unknown as THREE.WebGLRenderer,
      new THREE.Scene(),
      new THREE.PerspectiveCamera(),
      new THREE.Scene(),
      new THREE.PerspectiveCamera()
    );
    const internals = pipeline as unknown as PipelineInternals;
    internals.composer = {
      dispose: () => {
        throw new Error('context already destroyed');
      },
    };

    expect(() => pipeline.dispose()).not.toThrow();

    expect(internals.composer).toBeNull();
    expect(getIgnoredFailureCount('post:dispose')).toBe(1);
  });

  it('does not count a clean post-processing teardown', () => {
    const pipeline = new PostProcessingPipeline(
      createMockWebGLRenderer() as unknown as THREE.WebGLRenderer,
      new THREE.Scene(),
      new THREE.PerspectiveCamera(),
      new THREE.Scene(),
      new THREE.PerspectiveCamera()
    );
    const internals = pipeline as unknown as PipelineInternals;
    internals.composer = { dispose: () => undefined };

    pipeline.dispose();

    expect(getIgnoredFailureCount('post:dispose')).toBe(0);
  });

  it('keeps the direct-render tone mapping failure visible on a destroyed renderer', () => {
    const throwingRenderer = {
      get toneMapping(): number {
        return 0;
      },
      set toneMapping(_mode: number) {
        throw new Error('renderer destroyed');
      },
    } as unknown as THREE.WebGLRenderer;
    const pipeline = new PostProcessingPipeline(
      throwingRenderer,
      new THREE.Scene(),
      new THREE.PerspectiveCamera(),
      new THREE.Scene(),
      new THREE.PerspectiveCamera()
    );

    expect(() => pipeline.dispose()).not.toThrow();

    expect(getIgnoredFailureCount('post:restore-tonemapping')).toBe(1);
  });

  it('keeps cascades updating when one shadow map cannot be disposed', () => {
    const cascade = new ShadowCascadeController(new THREE.Scene(), new THREE.PerspectiveCamera());
    const light = {
      shadow: {
        map: {
          dispose: () => {
            throw new Error('map already released');
          },
        },
        needsUpdate: false,
      },
    };
    (cascade as unknown as CascadeInternals).csm = {
      lights: [light],
      update: () => undefined,
      remove: () => undefined,
      dispose: () => undefined,
    };

    expect(() => cascade.forceUpdateAllCascades()).not.toThrow();

    expect(light.shadow.map).toBeNull();
    expect(light.shadow.needsUpdate).toBe(true);
    expect(getIgnoredFailureCount('shadows:dispose-map')).toBe(1);
  });

  it('finishes CSM disposal and drops the reference when dispose throws', () => {
    const cascade = new ShadowCascadeController(new THREE.Scene(), new THREE.PerspectiveCamera());
    const internals = cascade as unknown as CascadeInternals;
    internals.csm = {
      lights: [],
      remove: () => undefined,
      dispose: () => {
        throw new Error('headless CSM');
      },
    };

    expect(() => cascade.dispose()).not.toThrow();

    expect(internals.csm).toBeNull();
    expect(cascade.isCsmActive()).toBe(false);
    expect(getIgnoredFailureCount('shadows:dispose-csm')).toBe(1);
  });
});
