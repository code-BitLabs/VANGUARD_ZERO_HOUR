import * as THREE from 'three';
import { vi } from 'vitest';

export interface MockAudioContextHandle {
  MockAudioContext: new () => AudioContext;
  getConvolverCount: () => number;
}

/**
 * Shared headless WebAudio context mock for unit tests in both `node` and `jsdom`.
 */
export function createMockWebAudioContext(): MockAudioContextHandle {
  let convolverCount = 0;

  class MockAudioNode {
    connect() {
      return this;
    }
    disconnect() {}
  }

  class MockGainNode extends MockAudioNode {
    gain = {
      value: 1,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    };
  }

  class MockBufferSourceNode extends MockAudioNode {
    buffer: AudioBuffer | null = null;
    loop = false;
    playbackRate = { value: 1, setValueAtTime: vi.fn() };
    onended: (() => void) | null = null;
    start = vi.fn();
    stop = vi.fn();
  }

  class MockAudioBuffer {
    readonly numberOfChannels: number;
    readonly length: number;
    readonly sampleRate: number;
    readonly duration: number;
    private readonly channels: Float32Array[];

    constructor(numberOfChannels: number, length: number, sampleRate: number) {
      this.numberOfChannels = numberOfChannels;
      this.length = length;
      this.sampleRate = sampleRate;
      this.duration = length / sampleRate;
      this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
    }

    getChannelData(ch: number): Float32Array {
      return this.channels[ch] ?? this.channels[0];
    }
  }

  class MockAudioContext {
    state: AudioContextState = 'running';
    currentTime = 0;
    sampleRate = 44100;
    destination = new MockAudioNode();
    listener = {
      positionX: { setValueAtTime: vi.fn(), value: 0 },
      positionY: { setValueAtTime: vi.fn(), value: 0 },
      positionZ: { setValueAtTime: vi.fn(), value: 0 },
      forwardX: { setValueAtTime: vi.fn(), value: 0 },
      forwardY: { setValueAtTime: vi.fn(), value: 0 },
      forwardZ: { setValueAtTime: vi.fn(), value: -1 },
      upX: { setValueAtTime: vi.fn(), value: 0 },
      upY: { setValueAtTime: vi.fn(), value: 1 },
      upZ: { setValueAtTime: vi.fn(), value: 0 },
    };

    createGain() {
      return new MockGainNode();
    }
    createBufferSource() {
      return new MockBufferSourceNode();
    }
    createConvolver() {
      convolverCount += 1;
      return { ...new MockAudioNode(), buffer: null };
    }
    createDynamicsCompressor() {
      return new MockAudioNode();
    }
    createBiquadFilter() {
      return {
        ...new MockAudioNode(),
        type: 'lowpass',
        frequency: { value: 1000, setValueAtTime: vi.fn() },
        Q: { value: 1 },
      };
    }
    createPanner() {
      return {
        ...new MockAudioNode(),
        positionX: { setValueAtTime: vi.fn(), value: 0 },
        positionY: { setValueAtTime: vi.fn(), value: 0 },
        positionZ: { setValueAtTime: vi.fn(), value: 0 },
        panningModel: 'HRTF',
        distanceModel: 'inverse',
        refDistance: 1,
        maxDistance: 100,
        rolloffFactor: 1,
      };
    }
    createBuffer(channels: number, length: number, sampleRate: number) {
      return new MockAudioBuffer(channels, length, sampleRate);
    }
    resume() {
      this.state = 'running';
      return Promise.resolve();
    }
    suspend() {
      this.state = 'suspended';
      return Promise.resolve();
    }
    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  return {
    MockAudioContext: MockAudioContext as unknown as new () => AudioContext,
    getConvolverCount: () => convolverCount,
  };
}

/**
 * Installs a no-op ResizeObserver mock on globalThis when missing (e.g., jsdom).
 */
export function installResizeObserverMock(): void {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
}

/**
 * Creates a structured mock of THREE.WebGLRenderer for headless testing without WebGL context leaks.
 */
export function createMockWebGLRenderer(): any {
  const gl = {
    isContextLost: () => false,
    getExtension: vi.fn(() => null),
    getParameter: vi.fn((param: number) => 0),
    getContextAttributes: vi.fn(() => ({ alpha: true, antialias: false, depth: true, stencil: false })),
    clearColor: vi.fn(),
    clearDepth: vi.fn(),
    clearStencil: vi.fn(),
  };

  return {
    domElement: (typeof document !== 'undefined'
      ? document.createElement('canvas')
      : { style: {}, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as HTMLCanvasElement,
    coordinateSystem: THREE.WebGLCoordinateSystem,
    outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.0,
    capabilities: { isWebGL2: false, maxTextures: 16 },
    shadowMap: { enabled: true, type: 2 },
    info: { reset: vi.fn(), render: { calls: 10, triangles: 500 }, memory: { geometries: 1, textures: 1 } },
    getContext: () => gl,
    getClearColor: vi.fn((target?: THREE.Color) => {
      const c = target ?? new THREE.Color();
      c.setHex(0);
      return c;
    }),
    getClearAlpha: vi.fn(() => 0),
    getRenderTarget: vi.fn(() => null),
    getPixelRatio: vi.fn(() => 1),
    getSize: vi.fn((target?: THREE.Vector2) => {
      const v = target ?? new THREE.Vector2();
      v.set(1280, 720);
      return v;
    }),
    getDrawingBufferSize: vi.fn((target?: THREE.Vector2) => {
      const v = target ?? new THREE.Vector2();
      v.set(1280, 720);
      return v;
    }),
    setSize: vi.fn(),
    setPixelRatio: vi.fn(),
    setRenderTarget: vi.fn(),
    clear: vi.fn(),
    clearDepth: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
  };
}
