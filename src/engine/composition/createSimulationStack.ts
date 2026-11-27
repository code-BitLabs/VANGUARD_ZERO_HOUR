import * as THREE from 'three';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { ResourceManager } from '@/src/core/ResourceManager';
import type { VFXPool } from '@/src/effects/VFXPool';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';

export interface SimulationStackInput {
  resources: ResourceManager;
  scene: THREE.Scene;
  viewModelScene: THREE.Scene;
  audio: AudioManager;
  vfx: VFXPool;
}

/**
 * Builds the authoritative fixed-step simulation world.
 *
 * KNOWN BOUNDARY DEBT: `SimulationWorld` currently receives the render scene, view-model scene,
 * `AudioManager` and `VFXPool`. That means gameplay code can reach presentation directly instead of
 * emitting cues. This factory is the single place that coupling enters the engine, so the audit and
 * eventual cue-based cutover have one owner. Do not widen this input without recording why.
 *
 * The simulation camera is allocated here, once, and is deliberately a different object from
 * `renderer.camera`: the world owns the authoritative camera pose and the renderer only applies it.
 * Never pass the render camera in.
 */
export function createSimulationStack(input: SimulationStackInput): SimulationWorld {
  return new SimulationWorld(
    { fixedDt: 1 / 60 },
    {
      scene: input.scene,
      viewModelScene: input.viewModelScene,
      camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000),
      resourceManager: input.resources,
      audio: input.audio,
      vfx: input.vfx,
    }
  );
}
